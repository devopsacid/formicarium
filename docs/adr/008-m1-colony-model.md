# ADR-008: M1 colony model

- Status: Accepted (working decisions, 2026-11-28). The coordinator settled the points the owner
  has not been asked about yet; they are listed in §m and remain open to owner review.
- Date: 2026-11-28
- Numbering: 006 (layers and navigation) and 007 (save format) are reserved for M2 (plan §5).
- Governs: plan M1.1–M1.9 (`packages/sim`, `data`, `protocol`, `app`, `render`, `ui`, `tools`).
- Sources:
  - `docs/spec.md` §2 (policy lever); §4 (life cycle, castes, two-nutrient economy, bodies and
    stomachs, polyethism, task allocation, death and hygiene); §5 (chambers, pheromone table);
    §11 (nest view, colony panel); §13 (tick order, trophallaxis, task allocation, components,
    testing).
  - `docs/implementation-plan.md` M1 table and exit gate, §3 items 5–6, §7, §8.
  - ADR-001…005 and their 2026-11-28 addenda.
  - Code as of main `5436f27`, in `packages/sim/src/`: `store`, `sim`, `scheduler`, `ants`,
    `tasks`, `spatial-hash`, `fields`, `world`, `scenario`, `tuning`, `aggregates`, `rng`,
    `validate-intent`, `input-log`, `replay` (`.ts`); in `packages/protocol/src/`:
    `snapshot-layout`, `intents`, `messages`, `input-log`, `world-objects`, `versions` (`.ts`).
- Values: `docs/design/m1-colony-numbers.md` (cited as N§x) and `docs/design/bibliography.md`.
  This ADR gives formulas, formats and where each value is read from. Every number in it is
  either quoted from the numbers file with its N§ reference or marked *tuning* (a model parameter
  in `tuning.colony`).

## Summary of decisions

| # | Decision |
| --- | --- |
| a | Carbohydrate is integer ng of sucrose equivalent, protein is integer ng of dry prey (ADR-005). Metabolism is a daily rate: per real day = per game day (ADR-001). Crop and reserve are game-unit stocks, so a colony takes 2–8 game days to starve. Brood food totals are life-history totals (× 28/365). **The per-trip load is the real load × a tuning multiplier k ∈ [1, 120], default 1.** The ×120 compression shows as foragers that work continuously, not as larger loads. Loads go to a per-nest store, and crops spread the food by trophallaxis. |
| b | The nest is one flat rectangular chamber on its own layer (`layer = 2 + nestIndex`), in side-view coordinates. Zones: queen, brood, store, entry. One portal links it to the surface entrance; ants cross by a deterministic teleport. The midden is outside, at a fixed offset from the entrance (N§7). One layered spatial hash covers all layers. Fields stay surface-only in M1. The M1 view is a Tab toggle between surface and nest. |
| c | Brood, the queen and corpses are **entities** in the ant store, told apart by `kind`, and change in place (egg → larva → pupa → worker; worker → corpse). Living scenarios set capacity to about 2.5 × the target adults (≈ 1.3 brood per worker, N§4.1), with egg cohorts as the fallback if the benchmark fails. Laying follows the N§2 rule with a satiety window. |
| d | Trophallaxis is by contact through the spatial hash, nest layer only. An initiator searches its own bucket every 10 ticks (staggered). The giver passes `fraction × difference / 2` (N§6). Pairs resolve in ascending (min, max) slot order, at most one per ant per tick. Panel totals are sums. |
| e | Response thresholds (N§8) use 8 lanes, with task id = lane + 1. The `thresholds` column holds base + a fixed individual offset. At evaluation the absolute-age bias (callow; nurse up to about 30 real days; forager from about 60) and the colony policy bias are added. Engagement probability is `s²/(s²+θ²)`, re-evaluated every 10 ticks (staggered), with a quit probability and hysteresis. The M0 forager becomes the FORAGE task's state machine. Idleness emerges and is never targeted. |
| f | Death causes are an enum. Dead adults become corpse entities. The death cue switches on 60 sim s after death (N§7) as a property of the corpse, not a field, and undertakers sense it in the 3 × 3 buckets around them. Undertakers carry corpses out to the midden. Every corpse is gone after 2 game days. Deaths are counted per cause, including the M1 outside hazard. |
| g | One keyed `policy` intent covers the forage, nurse, dig and guard bias, two caste stubs and a risk stub. Every worker's effective bias approaches the target exponentially with a 1-game-day time constant (N§8). |
| h | Costs are given per system across the 12 phases: 20,000 adults plus their brood ≤ 10 ms mean in Node on an idle machine (≈ 25 ms in a browser worker). |
| i | Version bumps: protocol 3, snapshot layout 2 (aggregates v2, visual codes), entity layout 2, input log 3, world objects format 2; new `inspect` messages. |
| j | New hash sections NESTS 6 and EVENTS 7; COLONY 5 extended; no save compatibility before M2. |
| k | Exit tests use the N§10 bands (B1–B10, S1–S4, P1–P4, Q1–Q4), with scenarios, windows and seeds. |
| l | Twelve work packages in three lanes; the protocol contract (F0) lands first. |

---

## a. Energy model

### a.1 Nutrients, holders and units

| Holder | Sugar (ng) | Prey (ng) | Where |
| --- | --- | --- | --- |
| Worker crop (social stomach) | `crop` Int32, cap `cropCapacityUgSugar` = 100 µg (N§1.3) | — | entity column 16 |
| Worker private reserve | `reserve` Int32, cap `reserveCapacityUgSugar` = 10 µg (N§1.3) | — | column 17 |
| Carried load or portion | `carriedAmount`, `carriedType` SUGAR_LOAD (1) | `carriedAmount`, `carriedType` PREY_LOAD (2) or PREY_PORTION (3) | columns 18–19 |
| Queen | `crop`, `reserve` with queen caps (§c.3) | protein buffer in `broodFed` | columns 16, 17, 35 |
| Larva | sugar received, in `crop` | protein received, in `broodFed` | columns 16, 35 |
| Nest store (one per nest) | `storeSugar` Amount64 | `storePrey` Amount64 | `NestTable` (§b), hash NESTS |
| Food pile | `pileStock` Amount64, `pileCap`, `pileRenewQ8` | idem | `WorldTables`, hash WORLD |

- Adults burn sugar only.
- Larvae need prey protein to grow (spec §4; N§0.1 C6).
- Larval sugar is kept (N§3.2; coordinator decision 8).
- Prey never turns into energy in M1.

`carriedType` values: 0 NONE, 1 SUGAR_LOAD, 2 PREY_LOAD, 3 PREY_PORTION, 4 CORPSE, 5 BROOD (M2),
6 SOIL (M2). The M0 value 1 (FOOD) becomes SUGAR_LOAD.

### a.2 Metabolism, reserve and starvation

Inputs: `metabolismRestUgSugarPerRealDay` (20 µg, dailyRate) and the activity ratios
1 / 3 / 5 / 8 (N§1.3, spec §4). At runtime:

```
restQ8      = round(20 × 1000 × 256 / 7200) = 711        // ng per tick, Q8 (2.78 ng per tick)
factorQ4[a] = ratio[a] × 16                             // rest 16, walk 48, carry 80, fight 128
costQ12     = restQ8 × factorQ4[a] × PHYSIO_PERIOD      // Q12 ng; < 2^31 checked at load
costNg      = (costQ12 >> 12) + (((rand(seed, PHYSIO, tick, id, 0) >>> 20) < (costQ12 & 4095)) ? 1 : 0)
```

- **Stochastic rounding.** The rest cost per visit is 27.8 ng, and truncating it would bias the
  cost by 3 %. Rounding up with a probability equal to the remainder keeps the expected cost
  exact and stays deterministic.
- **Period.** `PHYSIO_PERIOD = 10` ticks. Each worker is visited once per period, staggered by
  `due` (§h).
- **Activity class**, read at the visit:
  - FIGHT: M4.
  - CARRY: `carriedType ≠ 0`, or the ant is moving with its crop above `offerAbove` × cap (N§1.3:
    "moving with a load or full crop").
  - WALK: the ant moved this tick.
  - REST: otherwise.
- **Brood** has no metabolism. Larval sugar is a growth demand (§c.4).
- **The queen** costs `queenMetabolismRestUgSugarPerRealDay` (130 µg, N§2) at rest.

**Reserve and starvation**, in the same visit (N§1.3):

1. `reserve −= costNg`.
2. If `reserve < reserveRefillThresholdFraction × cap` (0.5) and `crop > 0`, move
   `min(crop, cap − reserve)` from crop to reserve.
3. **Slow:** with an empty crop and `reserve < slowBelowReserveFraction × cap` (0.2), set
   `speed = base × 0.5` (*tuning* `starveSpeedQ8` = 128, written on the visit) and the STARVING
   flag.
4. **Death:** `reserve ≤ 0` with an empty crop → `die(STARVATION)`.

There are no starvation hit points. Time to death follows from crop and reserve over the burn
rate. A resting worker with a full crop lasts (100 + 10) / 20 = 5.5 game days. A forager walking
at ×3 with an empty crop lasts about 0.17 game days (N§9.3). Coordinator decision 6 sets
colony starvation at 2–8 game days, not life-history scaled. `hp` stays reserved for combat (M4).

### a.3 Load value (coordinator decision 1)

```
loadNg[foodType] = round(realLoadUg × 1000 × loadMultiplier[foodType])     // multiplier 1..120, default 1 (ADR-005 §6.3)
realLoadUg       = sugarLoadUgSugar (100, N§1.4) for sugar foods, preyLoadUgPrey (100) for prey
```

**Why not ×120** (N§5.2). Literally, ADR-001's "×120 on the value of a carried load" means:

- 12 mg of sugar per trip, about 12 × the ant's body mass;
- about 4 trips per game day for a 1,000-worker colony;
- no traffic to form or hold a food trail, which with a 240 s half-life needs tens of passes per
  game day.

The stock argument agrees, independent of any biology. A ×120 load stands to a game-unit crop as
120 : 1, so one trip would fill 120 crops and a handful of trips would satiate a colony.

**Where the compression goes.** The 120 : 1 compression becomes **forager duty cycle**: game
foragers work nonstop at real speed, while real foragers spend most of the day resting or waiting
(N§5.2).

- Still daily-rate (×120 against per-second): metabolism; in M3, plant production and honeydew.
- Visible to the player: protein. A game worker costs 76.7 µg of dry prey (1,000 µg × 28/365), so
  one prey item raises about one worker (N§5.2).
- When to raise k: for source types far from the nest (M3 aphids 5 m away, k ≈ 5–10, N§5.2). Give
  that food type its own multiplier rather than raising all loads. `fm budget` reports k.

This supersedes the "intake per load, transfers" part of ADR-001 Consequence 1 (see the ADR-001
addendum).

### a.4 Worked budget (scenario `m1-colony`, values from N§5.1 and N§5.3)

**Trip time at the M1 geometry**, with sources 60–150 cm out:

- 2 × 100 cm at 3 cm/s × 1.4 tortuosity ≈ 95 s;
- plus 30 s at the source;
- plus about 60 s unloading;
- plus search losses.

That is **about 200 s, or 3.5 trips per forager per game day**.

*(Superseded: the as-built loads are `sugarRatio` 2 and `preyRatio` 3, 300 and 450 µg, and the trip
time gives **5.3 trips per forager per game day**; see the 2026-11-30 addendum table and the
2026-12-02 pre-deploy addendum §1. The numbers of §a.3 and §a.4 with k = 1 and 3.5 trips are the
original plan.)*

**Demand per game day:**

- sugar = workers × 35 µg + queen 130 µg + larvae × 27.8 µg;
- prey = larvae × 55.6 µg + eggs laid × 3.07 µg.

| Colony | Sugar per game day | Prey per game day | Sugar trips (100 µg) | Prey trips (100 µg) | Foragers needed at 3.5 trips | Share |
| --- | --- | --- | --- | --- | --- | --- |
| 10 workers | 0.76 mg | 0.61 mg | 8 | 6 | 3.9 | 39 % |
| 100 workers | 5.35 mg | 3.63 mg | 53 | 36 | 25.7 | 26 % |
| 1,000 workers | 49.2 mg | 29.8 mg | 492 | 298 | 225.6 | 23 % |
| 1,000 workers, literal ×120 | 49.2 mg | 29.8 mg | 4.1 | 2.5 | 1.9 | 0.2 % (no trail) |

**Balance condition**, checked by `fm budget`; CI fails if it does not hold:

```
foragersNeeded / workers ≤ share of workers past forageBiasStart that are not idle
```

- At 1,000 workers, about 42 % are older than 60 real days (N§4.2). With the 0.38 idle target,
  0.26 is available against 0.23 needed.
- The 10-worker start needs 39 %. This is why the forager bias can be overridden by need (§e.3),
  and why the start includes brood that ecloses within the first game day (N§12.1 item 6).

**After a sugar cut**, store, crops and reserves drain at 35 µg per worker per game day. Take a
store target of `storeBufferGameDays` × demand (*tuning*, default 1 game day = 49 mg) and crops
about 60 % full (60 µg per worker). A 1,000-worker colony then holds about 110 mg, which is 2.2
game days of demand. Foragers outside walk at ×3–5 with no access to the store, so they die
first. This matches N§10 S1 (first death at t = 0.5–2.5) and S3 (≤ 50 % alive at t = 5).

**Renewable supply** (N§5.3): 3 sugar sources renewing 25 mg per game day each, capped at 50 mg,
and 3 prey patches of 15 mg per game day each. The colony plateaus at 1,500–2,000 workers (B10).

### a.5 Food piles

`WorldTables` gains:

- `pileNutrient` (Uint8: 0 sugar, 1 prey) and `pileFood` (food type index);
- `pileStock` (Amount64), which replaces `pileAmount`;
- `pileCap` (Amount64) and `pileRenewQ8` (ng per tick, Q8, from `renewPerGameDayUg`, design
  class).

Pile behaviour:

- **Renewal** in the env phase, every 10 ticks: `stock = min(cap, stock + renew × 10 >> 8)`.
- **Pickup** takes `min(loadNg[food], stock)`.
- **Drinking at the source.** At a sugar source the forager also fills its own crop
  (`cap − crop`, from the pile), as real foragers drink at the source. It waits `sourceFeedS`
  (30 s, N§5.1) in a FEED_AT_SOURCE pause before turning home. Without this, a sugar cut would
  still feed foragers through the store.
- **Need-weighted trail.** The deposit becomes `foodDeposit × quality × fade × needQ8[nutrient] / 255`,
  so ants lay stronger trails to the nutrient the colony lacks (N§8, `portha2002`). This is one
  multiply in `#move`.

### a.6 Stores and unloading

Each nest has `storeSugar` and `storePrey` (Amount64) in its STORE zone. There is no hard cap:
the store target only drives the forage stimulus (§e.2).

| Event | Rule |
| --- | --- |
| Forager returns with a load | After the portal, UNLOAD steers to the store zone. Inside it: `store += load`, `carriedType = 0`, `loadsDelivered[nutrient]++`, then IDLE. Unloading time comes from the walk, about 60 s (N§5.1) |
| Nurse needs a portion | In the store zone, take `min(larvaFeedPortionUgPrey` (10 µg, N§3.2)`, storePrey)` as PREY_PORTION, and top up its own crop |
| Self-feeding | An IDLE ant with an empty crop and `reserve < 0.5 × cap` walks to the store (IDLE FEED) and takes `min(cap − crop, storeSugar)` |

---

## b. The nest in M1

### b.1 Representation

- **Table.** One nest per colony in M1, in a fixed table `NestTable`
  (`packages/sim/src/nest.ts`, at most `MAX_COLONIES` rows).
- **Layer id** = `2 + nestIndex` (ADR-003 column 7: layers 2..255 are nest cross-sections). Layer
  1 stays reserved for indoor.
- **Coordinates.** pu, as on the surface, in the side-view frame of the future cross-section:
  x to the right, y down (= depth), origin at the nest's top-left. M1 has no depth physics, but
  positions already use the M2 underground grid's frame, so nest code survives the swap (plan M1
  note, ADR-006).
- **Chamber.** The rectangle `[0, wPu) × [0, hPu)`, from the scenario's `nest.chamberWidthCm` and
  `nest.chamberHeightCm`. Sizing rule for scenarios: area ≥ (peak adults + peak brood) ×
  `nestAreaPerEntityCm2` (*tuning*, 0.05).
- **Zones.** Up to 8 axis-aligned, non-overlapping rectangles inside the chamber, of kind QUEEN 1,
  BROOD 2, STORE 3, ENTRY 5, PUPA 6 (treated as BROOD in M1) or GUARD 7 (treated as ENTRY in M1).
  The rest of the chamber is "general" (0). At load, a `zoneOfBucket` Uint8 grid over the
  chamber's 4 cm buckets is precomputed, so a zone lookup is a single array read.
- **Midden (kind 4)** is a surface point at `entrance + nest.middenOffsetCm`. The scenario
  validator requires an offset of at least `middenMinDistanceFromEntranceCm` (30 cm, N§7).
  Reasons: the numbers file's design default is refuse outside near the entrance; the M1 nest is
  one chamber (N§7); spec §5 allows "or outside".
- **Temperature.** `m1TemperatureC` is a constant 25 °C (N§1.1), so the development factor is 1.
  The Q10 curve comes in M3.1.

### b.2 Portal and crossings

`NestTable` row:

| Field | Meaning |
| --- | --- |
| `layer`, `colony` | layer id and owning colony |
| `entrance` | index into the `WorldTables` entrances |
| `portalX`, `portalY` | portal point on the top edge of the chamber |
| `w`, `h` | chamber size |
| `zones[8]` | kind and rectangle of each zone |
| `middenX`, `middenY` | midden point, surface pu |
| `storeSugar`, `storePrey` | Amount64 |

Crossings happen in the interactions phase:

| From → to | Who | Rule |
| --- | --- | --- |
| Surface → nest | A living-mode ant on layer 0 within `entranceRadiusPu` of its colony's entrance, in a homeward state: RETURN_LOAD, RETURN_EMPTY, a follower re-entering (as in M0's `#enterNest`), or an undertaker back from the midden | `layer = nest.layer`; `pos = portal + (0, entranceRadiusPu)`; `heading = 16384` (down); `homeX/Y = portal − pos`. Then UNLOAD if carrying, else IDLE |
| Nest → surface | A FORAGE ant in LEAVE, or an undertaker in CARRY, within `entranceRadiusPu` of the portal | `layer = 0`; `pos = entrance`; `homeX/Y = 0`. A forager then runs the M0 exit decision at once: it samples the food-trail ring (M0 `#idle` ring code, `recruitMin`) and FOLLOWs toward the strongest direction, or else SEARCHes with a random heading. An undertaker goes to TO_MIDDEN. A carried corpse follows its carrier's layer and position (§f.3) |

**Home vector per layer.** `homeX/Y` is relative to the entrance on the surface and to the portal
on the nest layer. It resets at every crossing. M0 path integration in `#move` keeps it current
on both layers, and LEAVE steers by it just as RETURN does.

**Steering to a target point** uses the bounded turn of `#goHome` toward `target − pos`. Targets:
store, larva, queen, corpse, a random chamber point, and on the surface the midden at
`homeVector + middenOffset`. The colony owns its nest, so direct steering is a fair stand-in for
the flow field that ADR-006 will add.

**Walls.** On a nest layer `#move` clamps to the chamber and reflects the heading, as the world
edge does on the surface. Crowding slowdown is off on nest layers (*tuning*
`nestCrowdSlowdown = false`), because brood piles would otherwise jam every zone.

### b.3 Spatial hash with layers

`SpatialHash` (`packages/sim/src/spatial-hash.ts`) becomes `LayeredSpatialHash`:

- one bucket grid per active layer (the surface covers the world; each nest covers its chamber),
  concatenated into one bucket index space (`bucketBase[layerSlot]`; a 256-entry Int8 maps layer
  to slot);
- one counting-sort pass over `[0, hwm)` puts each entity in its own layer's grid;
- queries: `countAt(layer, x, y)`, and `query3x3(layer, x, y)`, which writes up to 9 bucket
  ranges into scratch arrays (no closures, no allocation); a scan stops after `queryScanMax`
  (*tuning*, 16) entries.

Inclusion:

| Mode | Surface | Nest |
| --- | --- | --- |
| `toy` (M0 scenarios) | the M0 rule, bit for bit: alive, not DYING, `task ≠ IDLE` | — |
| `living` | every alive, non-DYING entity on layer 0 (foragers, undertakers, corpses) | every alive, non-DYING entity, including resting workers, brood, queen and corpses |

### b.4 Fields on the nest layer

None in M1:

- Brood hunger and the death cue are stimuli and corpse properties (§e, §f).
- The queen signal is reduced to a colony flag (§k Q4).
- `FieldSet` stays surface-only. `applyBrush` already ignores `layer ≠ 0`, and the UI disables
  brushes in the nest view.

ADR-006 adds a layer dimension to the field index once nest pheromones and the dig field arrive.

### b.5 Reduced detail and focus

`isFar` already treats `layer ≠ focus.layer` as far (ADR-003 §4). The nest-view toggle sends a
`focus` intent for the nest layer. At 10×, the layer the player is not watching steps at dt = 5.
The scheduler needs no change.

### b.6 What the renderer needs (minimal M1 view)

A toggle, not a split screen (that is M2.10):

- **Switching.** `Tab`, a click on the entrance sprite, or a HUD button switches the main viewport
  between "surface" and "nest of colony 0" (spec §11). Each view keeps its own camera.
- **The nest view draws:**
  - the chamber and the labelled zone rectangles (world objects format 2, §i);
  - only entities with `layer === nest.layer`, through the visual codes of §i.3: queen, eggs,
    larvae, pupae, corpses, and workers by activity;
  - store bars from aggregates 70–71 against the targets in 78–79.
- **The surface view** draws `layer === 0` plus the midden marker.
- **The entrance badge** "N in nest / M outside" reads aggregates 32 and 30.
- An inset (picture in picture) is optional polish for ui-designer.

### b.7 Colony model switch

The scenario field `colonyModel` is `"toy"` or `"living"`. It defaults to `"toy"`, so every M0
scenario is unchanged.

- **Toy:** the M0 systems only.
- **Living:** registers the M1 systems. It needs the `nest`, `species` and `founders` blocks.

`pnpm test:emergence` keeps running on toy scenarios with unchanged pass rates. The M0 RNG draw
order inside the forager code is kept.

---

## c. Brood and queen

### c.1 Entities, not cohorts (coordinator decision 7)

Brood (eggs, larvae, pupae), queens and corpses are rows of the ant store. `Kind`: 1 WORKER,
2 QUEEN, 3 MALE, 4 GYNE, 5 BROOD (exists), **6 CORPSE (new)**.

**Why entities.** Each of these needs the individual:

- nurses feed individual larvae through spatial queries;
- cannibalism takes individual eggs and young larvae in order (N§3.3);
- pupae eclose into workers in place (same slot, no spawn, the sprite survives);
- raids (M4) steal brood, and slave-raid pupae eclose in the raider's nest, which needs position,
  colony and carry state;
- the inspect tool picks brood.

Cohorts would duplicate all of this as group operations.

**Cost.** At about 1.3 brood per worker (N§4.1, B6), 20,000 adults come with about 26,000 brood.

| Item | Cost |
| --- | --- |
| Store memory | about 92 bytes per slot (ADR-003 §2 plus §i.4): 6 MB at 65,536 slots |
| Snapshots | 16 bytes × 65,536 × 5 slots = 5.2 MB |
| Tick time | brood enters only the hash rebuild and a physiology visit every 10 ticks (§h): about 0.5 ms in total |

**Capacity.** The spec's 20,000-ant budget counts adults (N§12.1 item 5).

- Living scenarios set `capacityAnts ≥ 2.5 × target adults`: `m1-colony` 8,192,
  `bench-20k-living` 65,536 (within ADR-003's maximum of 262,144).
- The queen does not lay while `liveCount ≥ capacity − spawnReserve` (*tuning*, 256).
- Rejected spawns are counted (aggregate 6).

**Fallback.** If `bench-20k-living` misses its §h target, eggs move to a cohort table: one row per
nest per 600-tick laying bin. Eggs are about 34 % of the brood (B7), are never fed and need only
a timer. Larvae and pupae stay entities.

### c.2 Columns per kind (no new columns beyond §i.4)

| Column | Worker | Queen | Brood | Corpse |
| --- | --- | --- | --- | --- |
| `birthTick` | eclosion tick (uint32 modular, below) | spawn tick | laying tick | unchanged |
| `lifespanTicks` | drawn at eclosion | drawn at spawn | current stage length, with jitter | — |
| `broodStage` | — | — | 0 egg, 1 larva, 2 pupa | — |
| `broodProgress` (Uint16 Q16) | — | laying accumulator | fraction of the current stage | — |
| `broodFed` (Int32) | — | protein buffer, ng | protein received, ng | — |
| `crop` | crop | crop | larval sugar received, ng | — |
| `destinedCaste` | — | — | set at pupation | — |
| `taskTarget` | task target | claiming nurse | claiming nurse | carrier or claiming undertaker |
| `taskTimer` | task timer or bout | — | ticks stalled (larva) | — |
| `taskState` | task state | — | — | 0 fresh, 1 cue active, 2 at midden |
| `deathCause`, `deathTick` (new) | — | — | — | set at death |

**Age** is `(tick − birthTick) >>> 0`, a uint32 modular difference.

- A founder that is already old at tick 0 gets `birthTick = (−ageTicks) >>> 0`.
- This needs no extra column and holds while `tick + ageTicks < 2^32` (ADR-001: no wrap within
  13.6 years).
- Code must never compare `birthTick` to `tick` directly.

### c.3 Queen and laying (N§2)

- **Placement.** She is spawned in the QUEEN zone with speed 0 and is never re-evaluated.
- **Eating.** She eats like a worker (crop → reserve). Queen crop and reserve caps are *tuning*
  (`queenCropCapacityUgSugar`, `queenReserveCapacityUgSugar`). The numbers file gives none, so
  the default is one game day of her need, 130 µg each (§m).
- **Sugar** reaches her crop by trophallaxis. She only receives, and initiators prefer her when
  she is in their bucket (§d).
- **Protein** comes only from nurses, as PREY_PORTION into `broodFed`. Nurses feed her when
  `broodFed < 2 × proteinPerEgg × eggsPerWindow`.
- **Laying** runs every tick in physiology, for one entity per colony:

  ```
  eggsPerGameDay = min(eggMax, eggBase + eggsPerWorker × workers) × satiety   // rates already × 365/28 at load (N§9.3)
  satiety        = min(1, protRecvEma / protNeedEma, sugarRecvEma / sugarNeedEma)                       // Q16
  acc           += eggsPerGameDay × satiety / 7200        // Q16 per tick; the rate is recomputed every 10 ticks in the colony phase
  if (acc ≥ 65536 && broodFed ≥ proteinPerEggNg && liveCount < capacity − spawnReserve) {
      acc −= 65536; broodFed −= proteinPerEggNg; spawn egg }
  ```

- **Satiety EMAs** are per-colony accumulators (hash COLONY), updated every 10 ticks:
  - time constant `queenLayingSatietyWindowGameDays` = 0.5 game days = 3,600 ticks;
  - update `ema += (x − ema) × 10 / 3600` in Q16, truncated toward zero, minimum step 1;
  - `protNeed` = current laying target × `proteinPerEggNg`; `sugarNeed` = her metabolism;
  - `…Recv` = what nurses and trophallaxis delivered in the window.

  A protein cut therefore drops laying within about one window (N§10 P1: ≤ 20 % within one game
  day).
- `acc` is kept in `broodProgress`, with its carry in `taskTimer`.
- **Egg position:** a deterministic random point in the BROOD zone, from draws 0–1 of
  `rand(seed, QUEEN, tick, queenId, k)`.
- **Queen death** (age, starvation, or the scenario event `removeQueen`) ends laying. There is no
  replacement (`queens: "single"`).

### c.4 Development (physiology, staggered every 10 ticks)

**Stage lengths.** Stage durations come from `egg/larva/pupaDurationRealDays` 12/18/18 (N§3.1,
lifeHistory class): 6,628 / 9,942 / 9,942 ticks. On entering a stage, an entity draws its own
length, `stageTicks × (1 + jitter × u)`, where `stageJitterFraction` = 0.1 and u is uniform in
[−1, 1] from the BROOD draw. The length is stored in `lifespanTicks`. Progress per visit is
`pQ16 = round(65536 × 10 / lifespanTicks)`.

| Stage | Rule |
| --- | --- |
| Egg | `progress += pQ16`. At 65,536 it becomes a larva |
| Larva | See the larva rules below |
| Pupa | `progress += pQ16`. At 65,536 it ecloses in place (below) |

**Larva rules:**

- **Gating by protein** (N§3.2):
  - `allowed = broodFed × 65536 / proteinPerWorkerNg + portionLeadQ16`, where
    `proteinPerWorkerNg` = 76,700 and the lead is one portion;
  - progress advances only while `progress + pQ16 ≤ allowed`; otherwise `taskTimer += 10`
    (stalled).
- **Hungry** when `progress × need >> 16` runs more than one portion ahead of `broodFed`. This is
  the N§3.3 brood-hunger rule.
- **Stalled** when `taskTimer ≥ larvaStallLimitTicks` (3 real days = 1,657 ticks). A stalled larva
  becomes a cannibalism candidate; it does not die on its own.
- **Sugar.** A feeding nurse also passes `min(nurseCrop, larvaSugarPortionNg)` into the larva's
  `crop`. The total is `larvaSugarPerWorkerRaised` × 28/365 = 38.4 µg. Sugar does not gate
  progress (N§3.2).
- **Pupation.** At 65,536 with `broodFed ≥ need`: set `destinedCaste = chooseCaste(…)`, then the
  larva becomes a pupa.

**Eclosion in place** sets:

- `kind = WORKER`, `caste = destinedCaste`, `birthTick = tick`;
- `lifespanTicks = round(lifespanPotentialTicks × (1 + 0.2 × u))` (N§1.2 jitter, SPAWN draw);
- `reserve = cap`, `crop = 0`;
- `thresholds` = base + individual offsets (§e.3);
- `task = IDLE`, `speed = speedUnits`;
- `eclosedCum++`.

**Caste hook.** `chooseCaste(species, broodFedNg, colonyWorkers, policy)` returns the minor-worker
index for *L. niger*, which has a single caste. It is the hook for majors (release 1.1) and for
gynes and males (M5; males come from unfertilised eggs, decided at laying). Nanitics are M2.

### c.5 Famine cannibalism (colony phase, every 10 ticks; N§3.3)

- **Trigger:** `storePrey == 0` and at least one stalled larva (`cannibalismStartStoreUgPrey`
  = 0).
- **While it holds:** eat up to `cannibalPerEval` brood (*tuning*, 4).
- **Order** (`cannibalismOrder`): eggs, then young larvae (lowest progress first), then old
  larvae; ties broken by ascending slot. Pupae are never eaten.
- **Recovery:** each item eaten returns `cannibalismRecoveryFraction` (0.5) of its invested
  protein (`proteinPerEgg` for an egg, `broodFed` for a larva) to the store.
- The death cause is CANNIBALISED, and the slot is freed.

Sugar famine causes no cannibalism in M1, because prey cannot feed adults.

---

## d. Trophallaxis

Scope: nest layers only in M1. The panel and the tests need the nest network, and sharing on the
surface would add cost on the busiest layer.

**Rule** (interactions phase, after the store interactions):

1. **Initiators.** Every worker on a nest layer that is due (`due(i, tick, dt, 10)`), not
   carrying, not in a bout, and whose crop fill is either ≥
   `trophallaxisOfferAboveFillFraction` (0.6) or ≤ `trophallaxisSolicitBelowFillFraction` (0.3)
   (N§6).
2. **Partner search.**
   - Scan the initiator's own bucket, starting at offset `rand(seed, TROPH, tick, id, 0) % count`
     and wrapping, for at most `queryScanMax` entries.
   - **Eligible:** an alive worker or the queen of the same colony; not DYING;
     `contactTick[j] ≠ tick`; not in a bout; squared distance ≤ `contactRadiusPu²` (*tuning*,
     0.6 cm); a fill gap that gives a transfer of at least `trophallaxisMinTransferUgSugar`
     (2 µg).
   - **Queen priority:** an eligible queen hungrier than the initiator beats the first worker
     found.
3. **Collect.** Append `(min(i, j), max(i, j))` to a fixed pair buffer (capacity `capacity / 2`)
   and mark `contactTick[i] = contactTick[j] = tick`. A slot thus appears in at most one pair per
   tick. Initiators run in ascending slot order, so the marks are deterministic.
4. **Resolve**, in buffer order (ascending by initiator, ADR-002 §6):
   - The giver is the ant with the higher crop **fill**. The queen never gives.
   - `amount = min((fillG − fillR) × fractionQ8 × capR >> 17, capR − cropR, cropG)`, where fills
     are Q8 and `fractionQ8` = 128 means 0.5. This transfers `fraction × (fillG − fillR) / 2` of
     capacity (N§6); a fraction of 0.5 closes half the gap.
   - Giver −= amount, receiver += amount.
   - Both start a bout: `taskTimer = trophallaxisBoutS` (10 s = 100 ticks, behaviour class),
     during which they do not move.
   - For the B9 spread test only, a scratch counter in the pair buffer marks "received from a
     forager pulse" (test harness).

**Rate limits:**

- one initiation per ant per 10 ticks;
- one pair per ant per tick;
- a busy bout of 100 ticks;
- the transfer cap above.

**No global counter.** Totals are sums from the physiology census plus the stores, published as
aggregates 70–79 (plan §3 item 5).

**Cost at 20,000 adults**, worst case with all of them in the nest:

- 2,000 due ants per tick;
- about 40 % pass the offer/solicit filter, giving about 800 initiators;
- × ≤ 16 scans = 12,800 cheap checks;
- target ≤ 0.3 ms (§h).

---

## e. Task allocation (N§8)

### e.1 Lanes, tasks, states

Task id = lane + 1; task 0 is IDLE. The ids are fixed forever, like `PheromoneType`.

| Lane | Task id | Task | States (`taskState`) | M1 |
| --- | --- | --- | --- | --- |
| — | 0 | IDLE | 0 REST, 1 MILL (walk to a random chamber point), 2 FEED (walk to the store) | yes |
| 0 | 1 | FORAGE (sugar and prey) | 0 LEAVE, 1 SEARCH, 2 FOLLOW, 3 FEED_AT_SOURCE, 4 RETURN_LOAD, 5 RETURN_EMPTY, 6 UNLOAD | yes |
| 1 | 2 | NURSE (larvae and queen care) | 0 FETCH (portion at the store), 1 SEEK (brood zone), 2 GO (to the claimed larva or queen), 3 RETURN_PORTION | yes |
| 2 | 3 | UNDERTAKE | 0 SEEK, 1 GO, 2 CARRY (to the portal), 3 TO_MIDDEN (surface), 4 RETURN (home vector) | yes |
| 3 | 4 | GUARD | 0 POST (rest in the ENTRY zone) | stimulus 0 (M4) |
| 4 | 5 | DIG | — | stimulus 0 (M2) |
| 5 | 6 | STORE / handle food | — | reserved |
| 6 | 7 | SCOUT | — | reserved; scouting is FORAGE SEARCH in M1 |
| 7 | 8 | reserved (fight) | — | M4 |

The M0 `Task` constants (`packages/sim/src/tasks.ts`: IDLE 0, EXPLORE 1, RETURN_FOOD 2,
RETURN_EMPTY 3) become FORAGE states. Toy mode keeps the M0 behaviour and RNG draws. Only the
stored ids change, which changes the hash once (layout 2).

The numbers file splits foraging into sugar and protein (N§8). M1 uses one FORAGE lane whose
stimulus is the larger of the two needs. Nutrient regulation comes from need-weighted trail
deposits (§a.5): ants take what the trail leads to and lay more trail to the nutrient in deficit.
M2 may split the lane once nest fields can carry per-nutrient signals.

### e.2 Stimuli (Q8, per colony = per chamber in M1, colony phase every 10 ticks)

| Lane | Formula (integers, `clamp255`) | Source in N§8 |
| --- | --- | --- |
| FORAGE | `max(sugarNeed, preyNeed) + recruit`, with `sugarNeed = 255 × max(0, 1 − meanNestCropFill / 0.6)`; `preyNeed = 255 × min(1, hungryLarvae / (storePreyUg / 100 + 1))`; `recruit = min(255, deliveriesLastWindow × recruitPerDeliveryQ8) × need / 255` | "Forage sugar" (crop fill, here as a chamber mean instead of the last 8 contacts) and "Forage protein" |
| NURSE | `255 × min(1, (hungryLarvae + queenHungry × queenWeight) / ((nursesEngaged + 1) × larvaePerNurse))` | brood hunger and queen care, here as a chamber count instead of a field |
| UNDERTAKE | `255 × min(1, cueCorpsesInNest / ((undertakers + 1) × corpsesPerUndertaker))` | death cue |
| GUARD, DIG | 0 | M4, M2 |

- All inputs are window sums from the physiology census, or stores.
- Engaging more workers lowers the stimulus, which closes each loop.
- Stimuli and accumulators are state, so they are hashed (§j).
- `storeBufferGameDays` (*tuning*, 1) sets the store level at which the forage need falls to 0,
  through `meanNestCropFill`: the stores keep crops topped up through FEED.

### e.3 Thresholds and age bias

Each ant's `thresholds` lanes (Uint8 × 8, column 24) hold **θ_ind = clamp(1, 255,
`thresholdBaseQ8` (128) + offset_k)**. The offset is uniform in ±`thresholdIndividualSpreadQ8`
(32), drawn at eclosion from `rand(seed, SPAWN, birthTick, id, 8 + k)` and fixed for life (N§8).

At evaluation:

```
θ_k = clamp(1, 255, θ_ind[k] + ageBias_k(age) + biasEff[colony][k])
```

`ageBias` is piecewise linear in absolute age (coordinator decision 3; N§0.1 C1; N§8). The ages
are lifeHistory class:

- A_c = `callowRealDays`: 5 real days = 2,762 ticks;
- A_n = `nurseBiasEndRealDays`: 30 real days = 16,570 ticks;
- A_f = `forageBiasStartRealDays`: 60 real days = 33,140 ticks.

The bias size is B = `thresholdAgeBiasQ8` = 48.

| Lane class | age < A_n | A_n ≤ age < A_f | age ≥ A_f |
| --- | --- | --- | --- |
| NURSE | −B | linear −B → +B | +B |
| FORAGE (and SCOUT) | +B | linear +B → −B | −B |
| Middle: UNDERTAKE, GUARD, DIG, STORE | +B/2 | −B/2 | +B/2 |

A callow ant (age < A_c) gets an extra +96 on every lane except NURSE.

**Need can override age.** A high stimulus still beats a +48 bias: at s = 255, θ = 176,
`P = s²/(s² + θ²)` = 0.68. So small colonies send young workers out (N§4.2, §a.4).

### e.4 Evaluation (decision phase, `due(i, tick, dt, 10)`, system TASKS = 13)

**Evaluable ants:** workers on a nest layer that are IDLE, in GUARD POST, in NURSE FETCH or SEEK
without a portion or claim, or in UNDERTAKE SEEK. Foragers outside, carriers and claimants are
never interrupted.

Draws: `u_j = rand(seed, TASKS, tick, id, j)`.

1. **Engaged in lane k.**
   - Quit if `(u_0 >>> 16) < quitQ16`, with `taskQuitProbPerEvaluation` = 0.008 (N§8; **superseded: 0.007,
     addendum 2026-12-02 §8 and 2026-12-02 pre-deploy §1**), or if
     `s_k + hysteresisQ8 < θ_k` (*tuning*, 16).
   - Foragers decide instead on return, at the end of UNLOAD: quit with probability
     `forageQuitProbPerTrip` = 0.1 (N§8), or when the stimulus is below threshold.
2. **IDLE.**
   - For `m = 0..7`, take lane `k = (start + m) & 7`, with `start = u_0 & 7`.
   - Compute `P_k = floor(s_k² × 65536 / (s_k² + θ_k²))` in doubles that hold exact integers below
     2^53 (ADR-002 §1).
   - Engage the first lane with `s_k > 0` and `(u_{1+k} >>> 16) < P_k`. The rotating start
     removes any lane-order bias.
   - A FORAGE engagement starts in LEAVE.
3. **Still IDLE.** FEED if hungry (§a.6). Otherwise MILL with probability `millQ16` (*tuning*),
   which mixes contacts for trophallaxis. Otherwise REST.

**Hysteresis** is the asymmetry between engaging (probabilistic, `s²/(s²+θ²)`) and staying
(only the quit draw, or a stimulus far below θ).

**Idle reserve.** No code reads an idle-share constant (a review rule). The 30–45 % idle share
(N§0.1 C7, B4) emerges, and M1.9 tunes it.

### e.5 Fixed-point formats

| Quantity | Format |
| --- | --- |
| Stimulus, threshold, age bias | Q8 (Uint8 or Int16) |
| Effective policy bias | Int32 Q16 (§g.2) |
| Probabilities | Q16; Q32 for per-tick hazards |
| Ages | uint32 ticks |

---

## f. Death and hygiene

### f.1 Causes

`DeathCause` is a Uint8; its ids are fixed forever.

| Id | Cause |
| --- | --- |
| 0 | NONE |
| 1 | STARVATION |
| 2 | AGE |
| 3 | PREDATION (M3) |
| 4 | COMBAT (M4) |
| 5 | DROWNING (M3) |
| 6 | HEAT (M3) |
| 7 | COLD (M3) |
| 8 | DISEASE (M2) |
| 9 | CANNIBALISED |
| 10 | TOXIN (M5) |
| 11 | REMOVED (scenario event) |
| 12 | OUTSIDE (M1 abstract outside hazard, N§1.2) |
| 13–15 | reserved |

**Outside hazard** (coordinator decision 8):

- On each physiology visit, a worker on layer 0 dies with probability
  `foragerHazardPerRealDay` × 10 ticks. The hazard is 0.02 per real day, lifeHistoryRate class:
  0.2607 per game day, 3.621 × 10⁻⁵ per tick (N§9.3).
- The draw is a Q32 comparison.
- The *tuning* switch `colony.outsideHazardEnabled` (default true) turns it off. Growth to 1,000
  workers then takes 18 game days (N§4.1).
- `insideHazardPerRealDay` = 0.
- M3 lowers the outside hazard to a residual once real predators exist.

**Counters**, per colony and hashed: cumulative and previous-game-day counts per cause, split into
adults and brood, plus starvation deaths on the surface (for S2).

### f.2 `die(i, cause)`, the single death path (`packages/sim/src/death.ts`)

- **Adult (worker, queen):** becomes a corpse in place.
  - `kind = CORPSE`, `deathCause`, `deathTick = tick`, `speed = 0`, `task = 0`,
    `taskState = 0` (fresh), `taskTarget = 0`.
  - A carried load is lost and counted as "food lost in deaths". A carried corpse is released.
  - Crop and reserve are zeroed and counted.
  - Claims that point at the dead ant fail their `isAlive` and kind checks at their next use.
- **Brood:** `store.kill(i)`, freed at commit. Dead brood is eaten, so no corpse remains.
- **Age:** on the physiology visit, `age ≥ lifespanTicks` → AGE.

### f.3 Corpses, death cue, undertakers, midden

**Cue.** A nest corpse becomes cue-active (`taskState = 1`) once
`tick − deathTick ≥ deathCueDelayTicks`. The delay is `deathCueDelaySec` = 60 sim s = 600 ticks, a
design value that is not converted (coordinator decision 4; N§0.1 C5). The corpse stays
cue-active until it is carried (spec §5: "until removed").

The cue is a **property of the corpse**, not a `PheromoneType.DeathCue` field (id 7 stays
reserved), because:

- a non-decaying float32 field cannot be un-deposited exactly once corpses share a cell;
- a non-diffusing field gives no gradient;
- local sensing produces the same behaviour in a single chamber.

`deathCueStrengthUnits` (N§7) waits for the nest fields of ADR-006.

**Sensing.** An undertaker in SEEK checks the 3 × 3 buckets around it (about 6 cm) for a
cue-active, unclaimed corpse on its layer. With none in range it walks a correlated random walk
in the chamber.

**Claim, carry and drop:**

1. **Claim:** the corpse's `taskTarget` = undertaker id.
2. **GO:** steer to the corpse.
3. **Pick up:** after `undertakerPickupS` (3 s = 30 ticks, N§7) within contact radius. The corpse
   gets `CARRIED`; the undertaker gets `carriedType = CORPSE` and `taskTarget` = corpse id.
4. **CARRY:** steer to the portal and cross to the surface (§b.2).
5. **TO_MIDDEN:** steer to `homeVector + middenOffset`.
6. **Drop:** within `entranceRadiusPu` of the midden point. The corpse gets `taskState = 2`,
   `CARRIED` is cleared, and its position becomes the drop point.
7. **RETURN:** follow the home vector back to the entrance and re-enter.

A carried corpse copies its carrier's `layer`, `posX` and `posY` in a follow pass at the end of
the movement phase. The corpse slot reads the carrier's columns and writes only its own
(ADR-002 §6).

**Decay.** Every corpse is freed once `tick − deathTick ≥ corpseDecayToGoneGameDays`, which is
2 game days = 14,400 ticks (design value, N§7), wherever it lies. Surface corpses (outside deaths)
are not retrieved in M1.

**Stimulus.** `cueCorpsesInNest` is a window sum. Disease from unremoved corpses is M2.7; the
counts are already published (aggregates 152–154), so M2 only adds the infection rule.

---

## g. Player policy intents

### g.1 Intent

```ts
export const PolicyKey = { FORAGE_BIAS: 0, NURSE_BIAS: 1, DIG_BIAS: 2, GUARD_BIAS: 3,
  CASTE_MAJOR_PCT: 4, CASTE_REPRO_PCT: 5, RISK: 6 } as const;     // ids fixed forever
export interface PolicyIntent { kind: 'policy'; colony: number; key: PolicyKey; value: number }
```

| Key | Range | Effect in M1 |
| --- | --- | --- |
| FORAGE / NURSE / DIG / GUARD_BIAS | −100..100 (integer) | Target bias for the matching lane: `targetQ8 = −value × policyTaskBiasMaxShiftQ8 / 100`, with a maximum shift of 40 (N§8). A positive slider lowers the threshold, so more workers take the task |
| CASTE_MAJOR_PCT | 0..100 | Stored; read by `chooseCaste` for species with majors (none in M1) |
| CASTE_REPRO_PCT | 0..100 | Stored; M5 |
| RISK | −100..100 | Stored; M4 |

- **Validation** in `validateIntent`, shared by the host, the log reader and replay: colony <
  `bounds.colonyCount`, a known key, and an integer value within the key's range.
- **Order:** validate, then log, then apply (the existing `applyAndLogIntent`). The intent is
  logged as record kind 5 (§i.5) and applied in phase 1 by setting `policyTarget[colony][key]`.

### g.2 Ramp (coordinator decision 5)

In the colony phase, every 10 ticks, for each bias lane (Q16):

```
diff    = (targetQ8 << 8) − biasEffQ16
step    = trunc(diff × 10 / policyRampTicks)          // policyRampGameDays = 1 → 7,200 ticks (N§8)
biasEff += step !== 0 ? step : sign(diff)
```

- This is an exponential approach with a time constant of 1 game day: 63 % of a change shows
  after 12 min at 1×.
- It acts on **every worker** at evaluation (§e.3).
- Caste sliders act on eggs laid after the change, so they lag by a brood cycle without any ramp.

**Against the spec.** Spec §2 says sliders "shift response thresholds of every worker; change
takes a brood cycle to show". The options:

- Latching thresholds at eclosion contradicts "every worker" and takes a worker generation.
- An immediate change contradicts the stated delay.
- The ramp keeps "every worker". It replaces "a brood cycle" (3.7 game days) with 1 game day so
  that the player can see the effect (N§8; the owner may revise).

---

## h. Systems by phase and cost

**Budget.**

- Spec §13: ≤ 25 ms per tick at 1×.
- M0 baseline: about 6 ms mean in Node with 20,000 scattered foragers on an idle machine; a
  browser worker is about 2.5× slower.
- **M1 target: ≤ 10 ms mean in Node, on an idle machine**, for `bench-20k-living`: 20,000 adults
  (about 23 % outside), brood about 1.3 per worker, capacity 65,536. That is ≈ 25 ms in the
  browser, and the plan §8 trigger.
- A measurement on 2026-11-28 under load from other agents gave 22.6 ms mean in Node for M0
  `bench-20k`, with decision at 61 % of the tick. CLAUDE.md warns that benchmarks vary 3–10×
  under load, so gates must run on an idle runner.

| Phase | System (file) | Work | Stagger | Target (Node, 20k adults + 26k brood) |
| --- | --- | --- | --- | --- |
| 1 intents | intents incl. `policy` (sim.ts); scenario events (events.ts); step pre-pass | per intent; per event; O(hwm) | — | 0.35 ms |
| 2 env | pile renewal (world.ts); nest temperature stub | per pile | every 10 | ~0 |
| 3 fields | FieldSet (surface) | unchanged | diffusion every 5 | 0.3 ms |
| 4 sensing | `LayeredSpatialHash` rebuild | O(hwm), one pass | — | 0.7 ms |
| 5 decision | allocation (allocation.ts) | 1/10 of nest workers | every 10 | 0.3 ms |
| 5 decision | forage state machine (ants.ts) | about 4,600 surface foragers per tick | M0 rules | 1.5 ms |
| 5 decision | nest behaviours (nurse.ts, undertaker.ts, idle in ants.ts) | movers only; resting ants exit early | target search on transitions | 0.8 ms |
| 6 movement | displacement, walls, path integration, deposits, carried follow (ants.ts) | ants with `speed > 0` and no bout | — | 1.2 ms |
| 7 interactions | piles, portals, store, feeding, corpse pickup and drop | per mover | — | 0.8 ms |
| 7 interactions | trophallaxis (trophallaxis.ts) | about 800 initiators × ≤ 16 scans | every 10 | 0.3 ms |
| 8 physiology | metabolism, starvation, outside hazard, ageing, census sums (physiology.ts) | 1/10 of slots | every 10 | 0.5 ms |
| 8 physiology | brood development, corpse cue and decay (brood.ts, death.ts) | 1/10 of brood and corpses | every 10 | 0.3 ms |
| 8 physiology | queen laying (queen.ts) | 1 per colony | every tick | ~0 |
| 9 colony | window close, stimuli, satiety EMAs, policy ramp, famine, day rollover (colony.ts) | per colony | every 10; rollover at `tick % 7200 = 7199` | 0.05 ms |
| 10 population | none | — | — | 0 |
| 11 commit | frees and spawns (store.ts; `onSpawn` initialises eggs) | per event | — | 0.1 ms |
| 12 publish | aggregates copy (aggregates.ts); **no entity scan** (the M0 carrying scan moves into the census) | 200 words | every publish | 0.05 ms |
| — | state hash | O(state), larger with brood | every 100 ticks | 0.3 ms amortised |
| | **Total** | | | **≈ 7.5 ms** (headroom to 10) |

**Window semantics.** At dt = 1, each slot is visited exactly once in any 10 consecutive ticks,
and the colony phase closes a window at every `tick % 10 === 9`, so the census sums cover every
entity exactly once. At 10×, far agents (dt = 5) can be counted 0 or 2 times in one window. The
published counts may then flicker. This is accepted for display, and the stimuli use the same
sums.

**If the target is missed:** first the egg-cohort fallback (§c.1), then the plan §8 response
(Rust/WebAssembly for fields and the agent step). The M1 exit includes the final WebAssembly
decision, measured against this table.

---

## i. Protocol, snapshot, aggregates, intents

The client lane owns this (CLAUDE.md). The contract is fixed here and lands first, as F0 (§l).

### i.1 Versions

| Constant | Old | New | Why |
| --- | --- | --- | --- |
| `PROTOCOL_VERSION` | 2 | 3 | `policy` intent, `inspect` messages, world objects format 2 |
| `SNAPSHOT_LAYOUT_VERSION` | 1 | 2 | aggregates v2 meanings, visual codes, entity flag bit 3 |
| `ENTITY_LAYOUT_VERSION` | 1 | 2 | columns `deathCause` and `deathTick`, scratch `contactTick`; `Kind.CORPSE`; task ids (§e.1) |
| `INPUT_LOG_VERSION` | 2 | 3 | record kind 5 `policy`; the header is unchanged from v2 |
| `WORLD_OBJECTS_FORMAT` | 1 | 2 | piles carry nutrient and cap; a nests block with the midden point |

Fixtures go in `packages/protocol/fixtures/snapshot-v2/` (ADR-004 Consequence 5).

### i.2 Aggregates, layout 2

All words are Int32. The sim writes words 0–199; the bridge's words 200–216 are unchanged. Every
value is instantaneous or cumulative. The blocks describe `PANEL_COLONY` (word 27; colony 0 in
M1). "Ug" means µg (1,000 ng).

| Words | Name | Meaning |
| --- | --- | --- |
| 0–2, 4–7, 24–26 | as v1 | word 2 = loads delivered (count, both nutrients) |
| 3 | FOOD_REMAINING_UG | sum over piles, µg |
| 8–23 | PILE_STOCK_UG | per pile, µg |
| 27 | PANEL_COLONY | colony index of the block |
| 28 | COLONY_FLAGS | bit0 living model, bit1 queen alive, bit2 famine, bit3 queen absent (orphan, Q4) |
| 29 | GAME_DAY | `floor(nextTick / 7200)` |
| 30 | WORKERS_OUTSIDE | workers on layer 0 |
| 32 | WORKERS | adult workers |
| 33 | QUEENS | |
| 34 | BROOD | |
| 35 | CORPSES | |
| 36–39 | AGE_CALLOW, AGE_NURSE, AGE_MIDDLE, AGE_FORAGER | workers by absolute age band (< A_c, < A_n, < A_f, ≥ A_f) |
| 40–47 | TASK_COUNT[0..7] | workers per task id 0..7 (0 idle, 1 forage, 2 nurse, 3 undertake, 4 guard, 5 dig) |
| 48–57 | AGE_DECILE[0..9] | workers per tenth of the potential lifespan (population pyramid) |
| 58 | WORKERS_STARVING | |
| 59 | MEAN_CROP_FILL_Q8 | nest workers |
| 60–62 | EGGS, LARVAE, PUPAE | |
| 63 | LARVAE_HUNGRY | |
| 64 | LARVAE_STALLED | |
| 70 | STORE_SUGAR_UG | |
| 71 | STORE_PREY_UG | |
| 72 | CROPS_SUGAR_UG | |
| 73 | RESERVES_SUGAR_UG | |
| 74 | CARRIED_SUGAR_UG | |
| 75 | CARRIED_PREY_UG | |
| 76 | BROOD_PREY_UG | sum of `broodFed` in living larvae |
| 77 | QUEEN_PREY_UG | |
| 78 | TARGET_SUGAR_UG | |
| 79 | TARGET_PREY_UG | |
| 80 | EGGS_LAID_CUM | |
| 81 | ECLOSED_CUM | |
| 82 | ADULT_DEATHS_CUM | |
| 83 | BROOD_DEATHS_CUM | |
| 84–99 | DEATHS_CUM[cause 0..15] | |
| 100–103 | PREV_DAY: eggs laid, eclosed, adult deaths, brood deaths | the last completed game day |
| 104–119 | PREV_DAY_DEATHS[cause 0..15] | |
| 120 | QUEEN_STATE | 0 none, 1 alive, 2 dead |
| 121 | QUEEN_RESERVE_Q8 | |
| 122 | QUEEN_SATIETY_Q8 | |
| 123 | QUEEN_LAY_RATE_PER_GAME_DAY | current target × satiety |
| 124 | QUEEN_AGE_GAME_DAYS | |
| 128–135 | STIMULUS_Q8[lane] | |
| 136–142 | POLICY_TARGET[key 0..6] | |
| 144–151 | POLICY_BIAS_EFF_Q8[lane] | |
| 152 | CORPSES_CUE | in the nest |
| 153 | CORPSES_MIDDEN | |
| 154 | CORPSES_SURFACE | outside the midden |
| 155 | STARVE_DEATHS_SURFACE_CUM | |
| 156 | LOADS_SUGAR_CUM | |
| 157 | LOADS_PREY_CUM | |
| 158 | LOAD_MULTIPLIER_SUGAR | k, shown for transparency |
| 159 | LOAD_MULTIPLIER_PREY | |
| 31, 65–69, 125–127, 143, 160–199 | reserved | 0 |

Per-day rates are the PREV_DAY words; the main thread does not compute differences. The curves
come from the cumulative words.

### i.3 Entity snapshot (16 bytes per entity, size unchanged)

- `flags`: bit0 alive, bit1 carrying, bit2 far, **bit3 starving** (new).
- `visual` = `kindCode << 4 | detail`, from the sim helper `visualCode(i)`, which the real backend
  uses (`packages/app/src/worker/real-backend.ts`):

| kindCode | Kind | detail |
| --- | --- | --- |
| 0 | worker | 0 idle, 1 forage outbound, 2 carrying sugar, 3 carrying prey, 4 returning empty, 5 nurse, 6 nurse with portion, 7 undertaker, 8 undertaker with corpse, 9 guard, 10 dig, 11 in a trophallaxis bout, 12 callow |
| 1 | queen | 0 |
| 2 | egg | 0 |
| 3 | larva | bit0 hungry, bit1 stalled |
| 4 | pupa | 0 |
| 5 | corpse | 0 fresh, 1 cue, 2 carried, 3 at midden |
| 6–7 | male, gyne | M5 |

### i.4 Entity columns, layout 2 (appended after column 36)

| # | Column | Type | Meaning |
| --- | --- | --- | --- |
| 37 | `deathCause` | Uint8 | §f.1; 0 while alive |
| 38 | `deathTick` | Uint32 | tick of death |
| S2 | `contactTick` | Uint32, scratch | last tick in a trophallaxis pair; not hashed, not saved |

### i.5 Messages, intents, log

```ts
// ToWorker additions
| { type: 'inspect'; id: number }   // 0 = stop; read-only, not logged, not an intent
// FromWorker additions
| { type: 'inspect'; tick: number; id: number; alive: boolean; words: Int32Array }  // 4 Hz while set
// IntentPayload addition
| PolicyIntent
```

**Inspect words**, Int32, in this order:

1. kind, caste, colony, layer, posX, posY;
2. task, taskState, ageTicks, lifespanTicks;
3. crop, cropCap, reserve, reserveCap, carriedType, carriedAmount;
4. broodStage, broodProgressQ16, broodFed, broodNeed, destinedCaste, deathCause;
5. θ_ind[0..7], θ_eff[0..7].

The sim exports `inspectWords(i, out)`. The inspect panel shows crop fill as a bar, not in µg
(N§5.2).

**World objects format 2:**

- header word 5 = nest count;
- piles, 7 words each: `x, y, layer, radiusPu, stockUg, nutrient, capUg`;
- nests, 51 words each: `layer, colony, entrance, w, h, portalX, portalY, middenX, middenY,
  zoneCount, reserved`, then 8 zones × `kind, x0, y0, x1, y1` (pu, nest frame).

**FLG1 version 3**, record kind 5 `Policy`: a 4-byte payload, `u8 colony, u8 key, i8 value,
u8 0`. Readers decode it in `packages/sim/src/input-log.ts`; the constants go in protocol
`LogKind` and `LogPayloadBytes`.

### i.6 Panel needs → aggregate words

| Spec §11 panel item | Words |
| --- | --- |
| Population pyramid by age and caste | 48–57, 36–39 (M1 has the worker caste only) |
| Workers by task | 40–47 |
| Food stores (carbohydrate, protein) | 70–79 |
| Brood pipeline | 60–64, 80–81 |
| Births and deaths per day by cause | 100–119; curves from 80–99 |
| Queen status | 120–124 |
| Policy sliders | 136–151 |

---

## j. Hash sections and input log

| Tag | Section | Content, in order | New in M1 |
| --- | --- | --- | --- |
| 1 | HEADER | unchanged (the ENTITY_LAYOUT_VERSION word is 2) | — |
| 2 | ENTITIES | all hashed columns, including 37–38 | columns |
| 3 | WORLD | as in M0, plus per pile `nutrient`, `food`, stock, cap (2 words each) and renew | extended |
| 4 | FIELDS | unchanged | — |
| 5 | COLONY | per colony: loads delivered per nutrient; cumulative and previous-day counters (§i.2); window accumulators; stimuli; satiety EMAs; policy targets and effective biases; famine and orphan flags; queen id; event-trigger latches | extended |
| 6 | NESTS | per nest: static geometry (layer, entrance, portal, chamber, zones, midden); `storeSugar` and `storePrey` (2 words each) | new |
| 7 | EVENTS | index of the next scenario event | new |

**Not hashed:**

- the layered spatial hash;
- the trophallaxis pair buffer (emptied within the tick);
- the scratch `contactTick`;
- the zone grid (derived from NESTS).

**Input log:** version 3 (§i.5). Scenario events are data covered by the data hash
(ADR-005 §8), not log records.

**Saves:** compatibility is not required before M2 (ADR-007). An M1 log replays only on an M1
build with the same data hash.

**Scenario events** come from `scenario.events[]`. They are applied in phase 1, after intents, in
array order. Each event has one trigger:

- `atGameDays`: a design-class time, `round(× 7200)` ticks;
- `whenWorkersAtLeast`: checked when the colony window closes; its latch is hashed.

Event kinds:

| Kind | Effect |
| --- | --- |
| `cutNutrient {nutrient}` | stock and renewal of every pile of that nutrient set to 0; for prey, the nest prey store is emptied too (N§10 P) |
| `removeQueen {colony}` | `die(queen, REMOVED)` |
| `addPile {pile}` | adds a pile |

These events make the exit tests replayable without test-only intents.

---

## k. M1 exit tests (headless, `packages/tools`, `fm colony <test>`)

The criteria are the N§10 bands (coordinator decision 9).

**Scenarios** (`colonyModel: "living"`):

- **`m1-colony`**, the N§10 default setup:
  - founders: a queen, 10 workers with ages spread evenly, 10 eggs, 10 larvae and 5 pupae with
    progress spread evenly;
  - the rich renewable supply of N§5.3;
  - 25 °C, no night;
  - capacity 8,192.
- **`m1-colony-lean`**: one third of that supply (plateau check).
- **`m1-sugar-cut`**, **`m1-protein-cut`**, **`m1-queen-removed`**: `m1-colony` plus one event
  triggered by `whenWorkersAtLeast: 1000`.
- **`bench-20k-living`**: §h.

**Seeds.** Nightly runs use 20 seeds per test, 8 jobs in parallel. A target passes when the seed
median is inside the band **and** at least 18 of 20 seeds are inside the wide band (N§10). Each
branch runs one seed of a smoke version: 2 game days, checking only that the pipeline flows and
that food is conserved.

**Measurement.** Counts are read from the aggregates, the same numbers the panel shows, after
each tick. `t` is game days after the event.

| Id | Test | Band (median) | Wide band (18/20) |
| --- | --- | --- | --- |
| B1 | game days to 100 workers | 6.5–10.5 | 5.5–12 |
| B2 | game days to 1,000 workers | 17–25 | 15–28 |
| B3 | doubling time between 100 and 1,000 | 3.0–4.6 gd | 2.6–5.5 |
| B4 | idle share in a fed colony (≥ 300 workers, 1-gd window, sampled every 600 ticks) | 0.30–0.45 | 0.25–0.50 |
| B5 | forager share at 1,000 (task FORAGE, or on layer 0) | 0.15–0.30 | 0.12–0.35 |
| B6 | brood : worker at 1,000 | 1.0–1.6 | 0.8–1.9 |
| B7 | egg : larva : pupa shares at 1,000 | 0.34 / 0.38 / 0.27, each ±0.06 | each ±0.10 |
| B8 | sugar : dry-prey intake at 1,000 (aggregates 156–157 × load) | 1.2–2.2 | 1.0–2.8 |
| B9 | trophallaxis spread of a marked pulse | 0.25 gd: ≥ 50 %; 1 gd: ≥ 80 % | ≥ 40 %; ≥ 70 % |
| B10 | plateau with rich supply (`m1-colony` run to 40 gd) | 1,300–2,300 | 1,100–2,600 |
| S1 | sugar cut: first starvation death | t = 0.5–2.5 | — |
| S2 | sugar cut: share of starvation deaths on the surface or among foragers, in the 2 gd after the first | ≥ 50 % | — |
| S3 | sugar cut: workers alive | ≤ 50 % at t = 5; ≤ 10 % at t = 9 | — |
| S4 | sugar cut: eclosions in t = 0–2 | ≥ 70 % of the pre-cut rate | — |
| P1 | protein cut: queen laying rate (word 123) | ≤ 20 % of pre-cut within t = 1 | — |
| P2 | protein cut: eclosions | < 10 % of pre-cut by t = 3; ≤ 2 % after t = 4.5 | — |
| P3 | protein cut: brood count | down by ≥ 50 % at t = 2 | — |
| P4 | protein cut: workforce | starvation deaths < 1 % of workers over t = 0–5; worker count within ±10 % of the background-mortality expectation | — |
| Q1 | queen removed: eggs laid after t = 0 | 0 | — |
| Q2 | queen removed: last eclosion | t ≤ 4.05; none after t = 4.1 | — |
| Q3 | queen removed: workers at t = 10 | 50–80 % of peak | — |
| Q4 | queen removed: orphan flag (word 28 bit 3; set after 3,000 ticks, the 5-min queen-signal half-life) | by t = 0.5 | — |
| X1 | performance | `fm bench bench-20k-living --gate --max-ms 10` on an idle runner (Node); browser perf e2e reported | — |
| X2 | M0 regression | `pnpm test:emergence` on toy scenarios with unchanged thresholds; golden replay regenerated once and identical in three browsers and Node | — |

**Mapping to the plan's M1 exit gate:**

| Plan exit criterion | Tests |
| --- | --- |
| "grows 10 → 1,000" | B2 |
| "starves correctly when either nutrient is cut" | S1–S4, P1–P4 |
| "queen removed: no new workers after one brood cycle" | Q1–Q2 |
| idle reserve | B4 |

---

## l. Lane split

Package ownership follows CLAUDE.md:

- sim lanes own `sim`, `tools`, `data`, `eslint.config.js` and `config`;
- client lanes own `app`, `render`, `ui`, `protocol` and `e2e`.

S1 and S2 are the two sim developers, F is the frontend developer. Each work package (WP) is one
worktree and branch, is written test-first, and is fast-forward merged after review.

**Order:**

1. F0 lands first (the contract).
2. Then S1-A, S2-A and F1, in parallel.
3. Then S1-B, S2-B, F2 and F3.
4. Then S1-C, S2-C and F4.
5. Then S1-D and S2-D.
6. Then S1-E / S2-E.
7. Last, the M1.9 balance pass (game-designer with S1).

| WP | Owner | Scope | Files owned (exclusive while open) | Needs | Done when |
| --- | --- | --- | --- | --- | --- |
| **F0** Protocol contract | F | Versions (§i.1); `PolicyIntent` + `PolicyKey`; `LogKind.Policy` and its payload size; `Agg` v2 indices; `EntityFlag.STARVING`; `Visual` codes and decoder; world objects format 2 codec; `inspect` message types; fixtures `snapshot-v2/` | `packages/protocol/**` | this ADR | protocol tests green; app still builds against a v2-tolerant stub |
| **S1-A** Data and runtime loader (M1.1) | S1 | ADR-005: schemas, `schema-check.ts`, `rules.ts`, `gen-data-types.ts`, generated types; `species/lasius_niger.json` transcribed from the numbers file; `foods.json`; `bibliography.json` from `docs/design/bibliography.md`; tuning additions (`colony.*`, load multipliers); scenario v2 fields (`colonyModel`, `species`, `nest`, `founders`, `events`, renewable piles); per-run `dataHashFor`; `packages/sim/src/runtime/*` (`loadRuntime`, absorbs `tuning.ts`); `fm budget`, `fm data-report` | `packages/data/**`, `packages/sim/src/runtime/**`, `packages/sim/src/tuning.ts`, `packages/tools/src/{gen-data-types,budget,data-report}.ts` | F0 | the CI data gates pass (ADR-005 §10); toy scenarios load unchanged |
| **S2-A** Kernel and nest (M1.2 base) | S2 | Store layout 2 (columns 37–38, scratch, `Kind.CORPSE`); `LayeredSpatialHash`; `nest.ts` (`NestTable`, zones, zone grid, midden point, portal crossing and in-nest steering helpers); `world.ts` (pile nutrient, food, Amount64, renewal); `events.ts`; the NESTS and EVENTS hash sections and the WORLD extension; `scenario.ts` (colony-model switch, founder spawn with modular `birthTick`, uses `loadRuntime`); `rng.ts` SystemIds 13–17 | `packages/sim/src/{store,spatial-hash,nest,world,events,scenario,rng,sim}.ts` and their tests | F0; the `loadRuntime` signature from S1-A (stubbed until merged) | toy hash differs only by layout; emergence gate unchanged; nest spawn and crossing tests |
| **F1** Client against fixtures | F | Real backend writes `visual` through the sim helper (stub until S2-B); world objects v2 consumer; stub backend producing v2 aggregates and a fake nest for UI work | `packages/app/**` | F0 | e2e green in both bridge modes |
| **S1-B** Physiology and energy (M1.2, M1.3) | S1 | `physiology.ts` (metabolism with stochastic rounding, crop → reserve, slowing, starvation death, outside hazard, ageing, census window sums); `stores.ts` (store operations, unload, withdraw, self-feed); pile pickup with nutrient, crop drinking and FEED_AT_SOURCE (only the pile branch of `#interact` in `ants.ts`, after S2-B merges) | `packages/sim/src/{physiology,stores}.ts` | S1-A, S2-A | unit tests per rule; starvation timing within the S1 band of `fm budget` |
| **S2-B** Forage as a task (M1.6 part 1) | S2 | `tasks.ts` ids (§e.1); `ants.ts` refactor (FORAGE states, LEAVE and UNLOAD, portal crossings, nest walls, follow pass for carried entities, need-weighted deposit); `visualCode()` | `packages/sim/src/{tasks,ants}.ts`, except the pile branch | S2-A | toy emergence rates identical; a living forager completes nest → pile → store |
| **F2** Colony panel (M1.8) | F (+ ui-designer) | Right drawer: pyramid, workers by task, stores, brood pipeline, births and deaths per day by cause, queen status; i18n keys (D4); crop shown as fill, not µg (N§5.2) | `packages/ui/src/panel/**`, `packages/ui/src/i18n/**` | F0, F1 | tester-ui pass on the stub; real data after S1-D |
| **F3** Nest view toggle | F | Tab / entrance click / button toggle; nest camera; chamber, zone and midden drawing; layer filter; visual codes; focus intent on toggle; brushes disabled in the nest view | `packages/render/**`, `packages/ui/src/hud.tsx` | F0, F1 | e2e: toggle, layer filter, focus intent logged |
| **S1-C** Brood and queen (M1.5) | S1 | `queen.ts` (N§2 laying rule, satiety EMAs); `brood.ts` (stage jitter, protein gating, larval sugar, stall, eclosion in place, caste hook); a cannibalism function that `colony.ts` calls | `packages/sim/src/{queen,brood}.ts` | S1-B | pipeline unit tests; protein-gating test; P1 timing on a tiny colony |
| **S2-C** Allocation and nest tasks (M1.6 part 2, M1.7) | S2 | `allocation.ts` (θ_ind, age bias, evaluation, policy handler and ramp); `nurse.ts`; `undertaker.ts` (including the trip to the midden); `death.ts` (`die`, corpses, cue, decay); idle REST, MILL and FEED | `packages/sim/src/{allocation,nurse,undertaker,death}.ts` | S2-B, S1-B (store API) | task tests on tiny worlds; policy intent replay test |
| **F4** Policy sliders and inspect | F | Sliders send `policy` intents (integers, one per change); inspect click and side panel fed by `inspect` messages | `packages/ui/src/policy/**`, `packages/ui/src/inspect/**`, `packages/app/src/worker/sim-host.ts` (inspect handler) | F0; S2-C for real data | intents logged and replayed; inspect e2e |
| **S1-D** Colony bookkeeping and aggregates (M1.4, publish part) | S1 | `colony.ts` (window close, stimuli, day rollover, famine, orphan flag, event-trigger latches); `aggregates.ts` v2; COLONY hash extension | `packages/sim/src/{colony,aggregates}.ts` | S1-C, S2-C | aggregates fixture test against the protocol's `Agg` |
| **S2-D** Trophallaxis (M1.4) | S2 | `trophallaxis.ts` (§d) | `packages/sim/src/trophallaxis.ts` | S2-C | pair-order determinism; conservation (Σ before = Σ after); B9 spread test; cost probe |
| **S1-E / S2-E** Scenarios, exit tests, bench, golden | S1 (tests), S2 (bench) | §k scenarios in `scenarios.json`; `fm colony`; nightly CI job (workflow change via devops); `bench-20k-living`; `pnpm golden:update` once | `packages/tools/src/colony*.ts`, `packages/tools/src/bench.ts`, `packages/data/src/scenarios.json` | all S WPs | §k green; owner sees the report |

**Conflict notes:**

1. `ants.ts` is the hot spot. S2-B owns it. S1-B touches only the pile branch of `#interact`, and
   rebases onto S2-B first.
2. S2-A owns the registration order in `sim.ts`. Later WPs register through the living-mode
   installer in `scenario.ts`, appended in phase order. S2 owns that function: S1 sends a
   two-line patch request, or S2 adds the call when merging.
3. `scenarios.json` belongs to S1-A until it merges, then to S1-E.
4. Protocol changes after F0 go through the architect (plan §7).

---

## m. Working decisions, simplifications and open questions

**Coordinator calls (2026-11-28)**, recorded as working decisions for owner review:

| # | Decision | Here |
| --- | --- | --- |
| W1 | Per-trip load = real load × k, with k ∈ [1, 120] as a tuning value, default 1; metabolism stays per game day | §a.3; ADR-001 addendum |
| W2 | Units: µg of sucrose equivalent and µg of dry prey (ng at runtime); rest 20 µg per game day, colony average 35; 76.7 µg of prey per worker; laying `min(100, 1 + 0.04 · workers)` eggs per real day × satiety | §a, §c.3 |
| W3 | Age bands by absolute age (callow to 5, nurse to 30, forager from 60 real days), overridable by need | §e.3 |
| W4 | Death-cue delay 60 sim s, not converted | §f.3 |
| W5 | Policy ramp with a 1-game-day time constant, not a brood cycle | §g.2 |
| W6 | Starvation pace: game-unit stocks, colony starvation over 2–8 game days | §a.2 |
| W7 | Brood as entities, capacity 2.5 × adults, egg-cohort fallback | §c.1 |
| W8 | Outside hazard kept (behind a tuning switch); larval sugar kept | §f.1, §c.4 |
| W9 | Exit targets are the N§10 bands | §k |

**Architect decisions in this ADR** (the owner may revise):

- The midden is outside, at an offset from the entrance (as the numbers file proposes).
- One FORAGE lane with need-weighted trails, not separate sugar and protein lanes.
- The death cue is a property of the corpse, not a field.
- No trophallaxis on the surface, and no retrieval of surface corpses, in M1.
- The queen gets protein directly from nurses. N§0.1 C6 softens the wording "only larvae digest
  solid protein".

**Open, for the game-designer:**

1. Queen crop and reserve capacities have no row in the numbers file. The default is 130 µg each,
   one game day of her need.
2. `storeBufferGameDays` (default 1) and the stimulus constants `larvaePerNurse`,
   `corpsesPerUndertaker`, `recruitPerDeliveryQ8` and `millQ16`. M1.9 tunes them against B4, B5
   and S1.
3. The larva/pupa split: 18/18 or 12/22/14 (N§3.1); on the review list.
4. Whether the 10-worker start can supply its 39 % forager need from young workers, or whether B1
   needs the "nest of 100" start (N§12.1 item 6).

---

## Addendum 2026-11-28: as built by the M1 lanes

Checked against main `1f42b76` (commits `e8a081b`…`ef99b4b`, after `6644c14`). The text above is
not changed; where the two disagree, this addendum wins. ADR-009 builds on the as-built rules.

### Hash sections (§j)

| Tag | Section | Change |
| --- | --- | --- |
| 5 | COLONY | Also holds the queen ledger (`ColonyLedger`: queen id and state, satiety EMAs, laying rates, eggs laid, eclosed, cannibalised, famine flag; `writeLedger`, 13 words per colony), the colony book (census, day windows, orphan flag) and the stores' load counters (`livingColonySection`, `colony.ts`). The separate ledger section 8 of lane S1-C is gone; tag 8 is unused |
| 9 | DEATH | Death counters (`DEATH_HASH_TAG = EVENTS + 2`, `death.ts`): per colony and cause, cumulative, current and previous day, adults and brood, surface starvation, food lost in deaths |
| 10 | ALLOC | Allocation state (`ALLOC_HASH_TAG = EVENTS + 3`, `allocation.ts`): window sums, stimuli, trail weights, policy targets and effective biases |

### Energy and foraging (§a, §e.2)

1. **Need-weighted trails act on the deposit only** (§a.5). There is no acceptance probability at
   a pile: a forager takes what it finds. The weight is relative, not absolute:
   `trailWeightQ8 = max(trailNeedFloorQ8, need × 255 / max(sugarNeed, preyNeed))` per colony and
   nutrient (floor 16, *tuning*), 255 when there is no need; the deposit is multiplied by
   `weight / 255` of the carried nutrient (`allocation.ts` `trailWeightQ8`, `ants.ts`).
2. **Forage room damping.** The FORAGE stimulus is `(max(sugarNeed, preyNeed) + recruit) × room`,
   with `room = (pool − foragers) / pool` in Q8 and `pool` = workers past the forager age, at least
   `forageShareFloorQ8` (153 = 0.6) of the colony (`forageRoomQ8`). Without it a saturated need
   sends almost every worker out, because engaging takes seconds and a trip takes minutes.
3. **Prey need** is demand-proportional (`preyNeedQ8`), replacing
   `255 × min(1, hungry / (storePrey / 100 + 1))`: demand = hungry larvae plus the queen's hunger
   per worker against `preyNeedHungryPerWorkerQ8` (128); damped by the part of a buffer of
   `preyStorePortionsPerLarvaCount` (3) portions per hungry larva that the prey store does not yet
   hold.
4. **Sugar need** is the larger of the crop need of §e.2 and a store need: the sugar store against
   `storeBufferGameDays` of the colony's demand, counting larvae at `larvaSugarDemandQ8` (203, about
   0.8 of a worker) and the queen.
5. **`storeBufferGameDays` = 2** (was 1): a working decision of the allocation lane; M1.9 retunes.
6. **NURSE stimulus** is 0 while the prey store holds less than one portion.
7. **Foragers top up their crops from the store at LEAVE**, at the portal, before crossing
   (`ants.ts`). A forager that meets only prey, or no pile, would otherwise run dry outside.

### Trophallaxis (§d)

1. **Donor threshold.** Only a crop at or above `offerAbove` (0.6) gives; §d let any fuller crop
   give, which bled mid-fill ants and moved the forage need.
2. **Cooldown, not a hold.** A pair marks both ants (`contactTick = tick + 1`) and both sit out the
   bout as a cooldown; neither is held still.
3. **Bucket search.** The partner search covers the buckets the contact disc touches (the own
   bucket, plus a neighbour only when the ant is within the contact radius of that edge), reading
   bucket runs directly in row-major order, ascending slot inside a bucket; the scan cap is
   `queryScanMax × TROPH_SCAN_FACTOR` (factor 1). Initiators are every tenth slot, staggered, and
   the hash is sorted only on ticks where an ant searches.
4. The pair buffer is fused with the resolve step (pairs are disjoint, so the result is the same).
5. **Store-drink gate.** `storeReachGate` limits drinking from the store to ants near the STORE
   zone; the living installer leaves `PhysiologySystem.storeAccess` null, so in production an ant
   may still drink anywhere in the chamber (the gate is used by the long-nest gradient test only).

### Queen and brood (§c)

1. **Satiety EMA** is an EMA of the delivered fraction (request-outcome form), not a ratio of two
   EMAs: protein = the share of her top-up request that was granted (1 while the buffer is full);
   sugar = her crop plus reserve against half a game day of her metabolism. The ratio form had no
   restoring force when delivery follows demand. Her protein buffer is topped up to two satiety
   windows of laying; the rate is kept as a Q24 egg count per tick (`queen.ts`).
2. Until nurses existed the queen and larvae drew from the store directly (`directFeeding`); with
   the allocation on, only nurses feed them.
3. **Famine flag** is set when the prey store is at or below `cannibalismStartStoreUgPrey` with a
   stalled larva, and cleared only when the store holds `FAMINE_CLEAR_PORTIONS` = 20 larval
   portions (hysteresis; a code constant marked `TODO(data)` in `brood.ts`). Famine cannibalism
   runs in the colony phase.
4. `removeQueen` leaves a queen corpse through `die()`; `die()` stamps cause and tick on killed
   brood as well.
5. The orphan delay is `ORPHAN_AFTER_TICKS` = 3,000 (code constant, `TODO(data)` in `colony.ts`).

### Nest view (§b.6)

1. **Camera world.** The nest view has its own camera per layer; its world is the nest frame
   shifted by an offset, with soil margins around the chamber and a surface strip on top
   (`packages/render/src/nest-geometry.ts`). The view fits between open panels and the dock.
2. **Keys.** Tab toggles surface and nest only when the canvas has focus and a nest exists, never
   with Shift (so Shift+Tab still moves focus back), other modifiers or key repeat
   (`view-toggle.tsx`). `N` toggles the view as a global shortcut (`hud-store.ts` `shortcutFor`).
   An entrance click and the view-bar button also toggle.
3. **Store gauges.** The sim has no store capacity, so a gauge's full scale is
   `max(2 × target, stock, 1)` (`storeLevel`), so the target tick sits at half height unless the stock exceeds twice the target.

### Versions (§i.1)

F0 shipped protocol 3, snapshot layout 2 and input log 3 with `ENTITY_LAYOUT_VERSION` still 1;
S2-A bumped it to 2 with the hashed layout change.

## Addendum 2026-11-30: L. niger revision, colony fix pass and the M1-D2 rules

Sources: the ADR-008 change request at the end of `docs/design/m1-balance-log.md` (lane M1-D2);
`docs/design/m1-colony-numbers.md` Revision 2026-11-28 (R.1–R.3) and Revision 2026-11-30
(D2.1–D2.7); the M1-COLONY-FIX part of the balance log. As-built items were checked against main
`0a0e6fe` (`packages/data/src/tuning.json`, `physiology.ts`, `nurse.ts`, `queen.ts`). The text
above and the 2026-11-28 addendum are not changed; where they disagree with this addendum, this
addendum wins. Part 4 is accepted but not yet in the code: until lane M1-COLONY-FIX2 lands it, the
as-built rules of parts 1–3 hold.

### 1. Stale numbers, replaced (as built since the L. niger revision R.1–R.3)

| Where | Was | Now |
| --- | --- | --- |
| §a.1 table | crop cap 100 µg; reserve cap 10 µg | crop 150 µg; reserve 15 µg (`seifert2017` mass 1.54 mg, N R7–R8) |
| §a.2 | rest 20 µg per game day; `restQ8 = round(20 × 1000 × 256 / 7200) = 711` (2.78 ng per tick); 27.8 ng per visit | rest 28 µg; `restQ8 = round(28 × 1000 × 256 / 7200) = 996` (3.89 ng per tick); 38.9 ng per visit |
| §a.2 | full crop lasts (100 + 10) / 20 = 5.5 game days; empty-crop forager at ×3 lasts 0.17 | (150 + 15) / 28 = 5.9 game days; 15 / (28 × 3) = 0.18 |
| §a.2 activity class | WALK = "the ant moved this tick" | as built: `moving` = worker with `speed > 0` and not IDLE REST (task ≠ IDLE or idle state ≠ REST); CARRY = `carriedType ≠ 0` (standing or not) or moving with crop above `offerAbove` × cap (`physiology.ts`). Replaced by part 4.1 |
| §a.3 | `realLoadUg` 100 µg for sugar and prey; ×120 = 12 mg per trip; a worker costs 76.7 µg of prey (1,000 × 28/365) | 150 µg each; ×120 = 18 mg; 118.1 µg (1,540 × 28/365). As built `loadMultiplier.sugarRatio` 2 and `preyRatio` 3, so game loads are 300 and 450 µg |
| §a.4 demand | sugar = workers × 35 + queen 130 + larvae × 27.8 µg; prey = larvae × 55.6 + eggs × 3.07 µg | sugar = workers × 49 (62 after part 4.1) + 130 + larvae × 42.8; prey = larvae × 85.6 + eggs × 3.07 |
| §a.4 table, k = 1 | 10: 0.76 / 0.61 mg, 39 %; 100: 5.35 / 3.63 mg, 26 %; 1,000: 49.2 / 29.8 mg, 492 + 298 trips, 23 %; ×120: 4.1 + 2.5 trips | at 49 µg: 10: 1.05 / 0.91 mg, 37 %; 100: 7.68 / 5.50 mg, 25 %; 1,000: 70.8 / 44.9 mg, 472 + 300 trips, 22 %; ×120: 3.9 + 2.5 trips. At 62 µg: 10: 1.18 / 0.91 mg, 40 %; 100: 8.98 / 5.50 mg, 28 %; 1,000: 83.8 / 44.9 mg, 559 + 300 trips, 25 %. As-built k (300 / 450 µg) at 62 µg, 1,000 workers: 279 + 100 trips, 108 foragers, 11 % |
| §a.4 after a sugar cut | drains at 35 µg per worker; store target 1 game day = 49 mg; crops 60 µg | drains at 49 µg (62 after part 4.1); `storeBufferGameDays` 2 (2026-11-28 addendum, energy item 5); crops 60 % = 90 µg |
| §a.4 supply | sugar 3 × 25 mg per game day, cap 50; prey 3 × 15 | R.3: sugar 3 × 37.5, cap 75; prey 3 × 22.5, cap 45. As built sugar ×2 over R.3 (75 per game day, cap 150); D2.4 plans ×1.5 (56.25, cap 112.5) after part 4 lands |
| §a.6 nurse row | portion 10 µg; "and top up its own crop" | portion 15 µg (N R13). The crop top-up was never built; part 4.2 builds it |
| §c.4 | `proteinPerWorkerNg` 76,700; larval sugar total 38.4 µg; eclosion lifespan jitter 0.2 | 118,137; 59.1 µg; `lifespanJitterFraction` 0.3 (lifespan 434 real days = 33.3 game days, `kramer2016`) |
| §m W2 | rest 20 µg per game day, colony average 35; 76.7 µg of prey per worker | rest 28, colony average 49 (62 after part 4.1); 118.1 µg |

Outside this ADR, the same numbers are stale in the ADR-001 addendum point 3 (12 mg per trip at
×120; now 18 mg) and ADR-005 §5 (27.8 ng per visit; now 38.9 ng). Those ADRs get their own addenda.

### 2. The queen takes unclaimed feeders (as built, fix pass step 1)

Replaces the queen column of §c.2 (`taskTarget` "claiming nurse") and the protein bullet of §c.3.

- **No claim.** The queen's `taskTarget` is never written. Any number of nurses may walk to her at
  once. Larvae keep the exclusive claim of §c.2.
- **Hungry** while `broodFed × 2 < queenBufferCapNg` and the colony is not in famine (`nurse.ts`
  `queenHooks.hungry`). The buffer cap is two satiety windows of laying at the current target rate:
  `2 × max(1, ceil(targetRateQ24 × window / 2^24)) × proteinPerEggNg` (`queen.ts`
  `queenBufferCapNg`, shared by the queen and nurse code).
- **Priority.** A nurse's target search tries its own colony's queen first, when she is alive, on
  the nurse's layer and hungry, and only then scans for a larva.
- **Feeding** credits `min(portion, cap − broodFed)`. A nurse that arrives when she is already full
  keeps its portion for a larva.
- This nurse priority is separate from the trophallaxis queen priority of §d, which is unchanged.

### 3. Other as-built rules from the fix pass (lane M1-COLONY-FIX)

| Rule | As built | Replaces |
| --- | --- | --- |
| Forager give-up, empty trips | A forager back without a load quits with the extra probability `colony.forageEmptyQuitProb` (0.5), on top of `forageQuitProbPerTrip`. A draw, not a per-ant counter, so the store layout is unchanged | §e.4 step 1 (forager quit) |
| Forager give-up, delivered share | The FORAGE need of each nutrient is capped by `forageTripCapQ8`: the share of recent trips that delivered that nutrient (Q16 averages of sugar loads, prey loads and empty returns over `forageTripWindowGameDays` 0.25). The cap is full at `forageTripProductiveFractionQ8` 128, with floor `forageGiveUpFloorQ8` 24 | §e.2 FORAGE row |
| Drink at the entrance | A returning forager tops up its crop from the store at the portal on every trip, not only at LEAVE | 2026-11-28 addendum, energy item 7 |
| Forager pool cap | `forageRoomQ8` takes a fifth argument: the pool is at least `forageShareFloorQ8` (89 = 0.35, was 153) and at most `forageShareCapQ8` (77 = 0.30, 255 = off) of the colony (`max(old, floor)`, then `min(·, cap)`: the cap wins) | 2026-11-28 addendum, energy item 2 |
| Search time limit | Living foragers give up a SEARCH after `colony.forageSearchMaxS` 150 s; the toy keeps `ant.searchMaxS` 900 s | §e.1 FORAGE SEARCH (unbounded in the text) |
| Nurse evaluable with a portion | A nurse in SEEK with no target is evaluable while it carries a portion; quitting returns the portion to the store (`allocation.ts`) | §e.4 "Evaluable ants" (NURSE only "without a portion or claim") |
| Nurse stimulus constant | `larvaePerNurseCount` 12 (was 4) | §e.2 NURSE row, value only |
| Store reach gate | On in living colonies: drinking from the store only within `storeReachCm` 12 of the STORE zone; the queen is exempt | 2026-11-28 addendum, trophallaxis item 5 |
| Famine clear and orphan delay | In tuning, not code constants: `colony.famineClearPortionsCount` 20 and `colony.orphanAfterSec` 300 (= 3,000 ticks; the loader rejects 0 portions and a delay under one tick). Hash unchanged by the move | 2026-11-28 addendum, queen and brood items 3 and 5 |

### 4. Accepted D2 rules: accepted, being implemented by lane M1-COLONY-FIX2

Every rule is integer-only (ADR-002), allocates nothing in the tick path, and reads its constants
from `packages/data` with unit suffixes. The toy scenario runs neither physiology nor nurses, so
none of these should move the golden hash; if one does, the lane regenerates it and reports why.

**4.1 Activity factor by carried mass, only while moving (D2.1; replaces the §a.2 activity class
and the `costQ12` formula).**

- `moving` = not in a stand state (nurse feeding bout, FEED_AT_SOURCE, IDLE REST, trophallaxis
  cooldown; `walker.standing`) and `speed > 0`. A standing ant pays rest whatever it holds.
- At load, in Q8 (256 = ×1): `walkQ8` = 768; `cropExtraQ8 = round(walkQ8 × 0.6 × 0.4)` = 184
  (species `activityFactor.internalLoadCostRatio` 0.6, `schilman2005`;
  `castes.worker.cropFullLiquidMassFraction` 0.4); `loadExtraQ8[t] = round(walkQ8 × 1.0 ×
  loadFreshMg[t] / 1.54)` (`externalLoadCostRatio` 1.0, `nielsen2001`; tuning
  `colony.preyFreshPerDryRatio` 3.33): PREY_LOAD 249, PREY_PORTION 25, CORPSE 768, SUGAR_LOAD 0;
  `capQ8 = 256 × carryRatio` = 1,280. `carryRatio` (5) is now the ceiling. The load multiplier k
  does not enter.
- Per visit: `factorQ8 = 256` if not moving; otherwise `fillQ8` = 256 when carrying SUGAR_LOAD,
  else `floor(crop × 256 / cropCap)`; `locoQ8 = walkQ8 + ((cropExtraQ8 × fillQ8) >> 8) +
  loadExtraQ8[carried]`; `factorQ8 = min(capQ8, 256 + floor((locoQ8 − 256) × speed /
  speedUnits))`.
- `costQ12 = (restQ8 × factorQ8 × PHYSIO_PERIOD) >> 4` (at most 996 × 1,280 × 10 < 2^31). The
  stochastic rounding of §a.2 stays. FIGHT keeps its own ratio (M4).
- §a.4 colony average: 1.75 → 2.2 × rest = 62 µg per game day
  (`colony.budget.avgMetabolismUgSugarPerRealDay` 49 → 62). Reason: brood development is
  compressed ×28/365, so game nurses work nonstop like game foragers (§a.3) and walk most of the
  time. `allocation.ts` `AVG_ACTIVITY_Q4` becomes `round(16 × avgMetabolism / rest)` = 35, read
  from data instead of the hard-coded 28.

**4.2 Nurse crop top-up at FETCH (D2.3; implements the §a.6 nurse row).**

- At FETCH in the store zone: `crop += min(cropCap − crop, storeSugar)` through the store API.
- A feeding passes larval sugar only from a crop above `colony.nurseLarvaSugarAboveFillFraction`
  0.6 (Q8 at load): `min(crop − floorNg, larvaSugarPortionNg)`, else 0.
- No relay through other workers; trophallaxis stays as it is.

**4.3 Nurse throughput (D2.2 a; amends §a.6 and §e).**

- A nurse takes up to `colony.nursePortionsPerTripCount` (4) portions at FETCH:
  `min(4 × portion, storePrey)`. Each feeding passes `min(carriedAmount, portion)`; with prey left
  it returns to SEEK; RETURN_PORTION deposits the rest.
- The target scan starts at `rand(seed, TASKS, tick, id, 21) % n` over the concatenated 3 × 3
  bucket runs and wraps once (as §d does). The caps (16 larvae, 128 entries) stay.
- The `nurse.ts` constants move to tuning with no behaviour change: `nurseSeekTimeoutS` 60,
  `nurseWaypointS` 10, `nurseFindPeriodTicks` 5, `nurseFeedRadiusContactCount` 2.

**4.4 Laying brake (D2.2 b; amends the §c.3 laying rule).**

- `eggsPerGameDay = target × satiety × brake`.
- In the queen's colony-phase evaluation (every 10 ticks), Q16: `hs = larvae > 0 ? floor(hungry ×
  65536 / larvae) : 0`; `bP` = 1 at `hs ≤ h0`, the floor at `hs ≥ h1`, else `max(floor, (h1 − hs)
  / (h1 − h0))`; `bS = min(1, storeSugar / (sS × sugarBufferTarget))` (1 when that target is 0);
  `brake = emaStep(brake, min(bP, bS), period, queenLayingSatietyWindow)`.
- Tuning: `colony.layBrakeHungryShareStartFraction` h0 0.3, `layBrakeHungryShareFullFraction` h1
  0.6, `layBrakeFloorFraction` 0.25, `layBrakeSugarStoreFraction` sS 0.25.
- `brake` is one more ledger word, hashed in COLONY (tag 5). The larva count comes from the census.
  Publishing the brake as an aggregate is optional and, if wanted, is a protocol change through the
  architect (snapshot layout bump and an ADR-004 addendum).

**4.5 Triage and the famine trigger (D2.2 c; amends §c.4 and §c.5).**

- Famine trigger: `cannibalismStartStoreUgPrey` 0 → 15 (less than one portion). At 0, the 50 %
  protein that cannibalism returns lifts the store above 0 and stops the next evaluation.
- Triage: in the brood visit, a larva whose stall counter `taskTimer` reaches
  `brood.larvaTriageStallRealDays` 6 real days (3,314 ticks, lifeHistory class, twice the stall
  limit) is eaten: death cause CANNIBALISED, `(broodFed × recoveryQ8) >> 8` back to the prey store.
  At most `cannibalPerEvalCount` per colony per period; the counter is a ledger word reset in the
  colony phase. This runs whether or not the famine flag is set.
- Pupae are still never eaten. The famine order of §c.5 is unchanged.

### 5. Band changes in §k

| Id | Was | Now | Why |
| --- | --- | --- | --- |
| Q2 | last eclosion t ≤ 4.05 | t ≤ 4.5 | triage bounds a consecutive stall at 0.46 game days: 4.05 + 0.46 (D2.3) |
| Q3 | workers at t = 10: 50–80 % of peak | 80–95 % of the peak, peak = the maximum over t = 0–10 | the outside hazard is 0.005 per real day, not 0.02; expected 0.86–0.90 (D2.3) |
| S2 | share of starvation deaths on the surface or among foragers in the 2 gd after the first ≥ 50 % | share of foragers or surface ants among the first `ceil(0.02 × workersAtCut)` starvation deaths after the cut ≥ 50 % | the §a.4 argument supports the first deaths only; the give-up rules bring foragers in within a few trips (D2.3) |
| B8 | target value 1.58 (implicit in the budget) | target value 1.87 = 83.8 / 44.9; band 1.2–2.2 and wide band unchanged | part 4.1 budget (D2.1) |

S2 and Q3 are open to owner review (D2.6 questions 1–2). Lane M1-COLONY-FIX2 changes the gate in
`packages/tools/src/colony.ts` accordingly. Nothing else in §k changes; the cut events stay at
`whenWorkersAtLeastCount: 1000` (D2.4).

## Addendum 2026-12-02: M1 exit gate passed, living scenarios enabled

Sources: `docs/design/m1-balance-log.md` Passes 3–6; `docs/design/m1-colony-numbers.md` Revision
2026-11-30 (D2) and Revision 2026-11-30 (b) (D3.1–D3.8); git log `aa95a96..d5ec1a3`. Each item
was checked against main `d5ec1a3` (`packages/data/src/tuning.json`, `scenarios-living.json`,
`species/lasius_niger.json`, `packages/sim/src/{brood,ants,nurse,queen,allocation}.ts`,
`packages/tools/src/colony.ts`, `packages/app/src/client/scenario-table.ts`,
`packages/ui/src/world/world-choices.ts`). The text above and the earlier addenda are not
changed; where they disagree with this addendum, this addendum wins. The trail-toy golden
(`62dd5d6171510ed3`) and the war-duel golden (`5c5b41aa8cca2385`) did not move through any of
these changes, because toy and war scenarios never load the living rules.

### 1. D2 rules as built (part 4 of the 2026-11-30 addendum), with the FIX2 data changes

Part 4 (4.1–4.5) is in the code as written there (lane M1-COLONY-FIX2, commits up to `aa95a96`),
except for three data values. The numbers file accepted all three (D3.4):

| Key | Part 4 text | As built | Why (balance log Pass 3, numbers file D3.4) |
| --- | --- | --- | --- |
| `colony.larvaePerNurseCount` | 12 (part 3) | **2** | With 12, a young colony with 5–12 hungry larvae never recruits a nurse, so the brake and triage deadlock it (214–283 workers at gd 40). A nurse keeps about 2.7 larvae fed at 4 portions per trip |
| `colony.layBrakeHungryShareStartFraction` / `…FullFraction` | 0.3 / 0.6 | **0.45 / 0.75** (floor 0.25 unchanged) | Nurses feed in cohorts, so a healthy colony measures 0.30–0.45 hungry; h0 belongs at the top of that range |
| Sugar piles of `m1-colony` and the three cut scenarios | ×1.5 over R.3 (D2.4) | **×1.25**: stock and cap 93,750 µg, renew 46,875 µg per game day per pile | ×1.5 gave a median B10 of 2,326, over the band |

`m1-colony-lean` keeps one third of the old supply.

### 2. §k B8 redefined: net intake at the piles

- **B8** is now the sugar : prey ratio of the **net intake over the 2 game days that end at the
  1,000-worker sample**, counted at the piles. Net intake is the amount taken from the piles minus
  the growth of what the colony holds over the same 2 gd (sugar: store, crops, reserves, loads in
  hand; prey: store, loads in hand). Code: `netIntakeRatio` and `PileTakeCounter` in
  `packages/tools/src/colony.ts` (commit `7dd3d36`).
- Target 2.25 (re-derived from the pupation flow, D3.1). Band **1.8–2.8**, wide band **1.5–3.3**
  (were 1.2–2.2 and 1.0–2.8). This replaces the B8 row of part 5 of the 2026-11-30 addendum.
- Two info rows, not judged: **B8cum** (the old cumulative delivery ratio up to 1,000 workers) and
  **Wburn** (implied sugar burn per worker per game day over the same 2 gd).
- No change to `storeBufferGameDays`: at the mark the sugar store is falling, not growing (D3.1).

### 3. §c.5 famine triage, income clause (replaces the famine clear rule)

- The famine flag clears **only on prey delivered from outside** since it was set. The two old
  clear branches (store at `famineClearPortionsCount` portions; no brood and one portion) are
  deleted. Protein that cannibalism and triage return to the store does not count.
- New ledger word **`famineIncomeNg`** (Uint32 per colony, `queen.ts`), hashed in COLONY right
  after `famine`. It is reset to 0 when the flag goes from 0 to 1 (`brood.ts` `updateFamine`). At a
  forager UNLOAD of a `PREY_LOAD` while the flag is set, the load amount is added, saturating at
  2^31 − 1 (`ants.ts`). The flag clears when `famineIncomeNg ≥ larvaFeedPortionNg ×
  famineClearPortionsCount` = 15 µg × 20 = 300 µg.
- `LEDGER_WORDS_PER_COLONY` is **16** (was 15 after the brake word of part 4.4), so the COLONY hash
  section is 16 words per colony. The hash change only reaches living scenarios.

### 4. §c.5 famine feeding clause

During a famine a nurse accepts a larva as a target only when its `broodProgress` is at least
**`colony.famineFeedMinLarvaProgressFraction` 0.8** (Q16 52,429; `nurse.ts`). The queen is
already not hungry during a famine (part 2). The census still counts the excluded larvae as
hungry, so the laying brake sees them. The recipe's value was 0.7; at 0.7 P2a measured 0.2007
(fail, 8 seeds), so the recipe's data-only fallback 0.8 was taken (commit `27b18cd`; P2a 0.035).

### 5. Forager fuel rule: built, then reverted

D3.4's forager fuel rule (a forager drinks only to `colony.forageFuelFillFraction` 0.3 of its
crop at LEAVE and at the entrance) was built in `756546c` and `bc9d5c8` and reverted in
`8751877` and `a892632` (owner decision, 2026-11-30). It did not move S2 (every early starvation
victim had an empty crop; the order of death is by who holds the last sugar, not the size of the
foragers' fuel). The tuning key, its schema entry, the generated type and the wiring are gone. The
"drink at the entrance" rule of part 3 stands. Reverting it raised the B4 median from 0.43 to
0.4412 and dropped B4 to 17/20 (Pass 5), which item 8 then fixed.

### 6. §k S2 is report-only

Owner decision, 2026-11-30: S2 (share of foragers or surface ants among the first
`ceil(0.02 × workersAtCut)` starvation deaths after a sugar cut) is an info row and is not judged
(`colony.ts`, commits `b7289e4`, `077a28c`). It measures 0.05–0.08. The model's answer is that the
first deaths are nurses and idle ants inside the nest. If a later pass wants foragers to die
first, the lever is who holds the last sugar, for example no entrance drink when the store is
under one game day of demand (balance log Pass 4). The 2026-11-30 addendum's S2 row, "open to
owner review", is closed.

### 7. §k B9 is proved by a sim test, not by `fm colony`

`fm colony` does not measure B9: it would need a scratch counter that the sim does not keep. The
B9 row in `colony.ts` is an info row that points to the test. The proof is
`packages/sim/src/trophallaxis.test.ts`, "spread from returning foragers (B9 mechanism)": foragers
landing at one edge of a 14 × 11 cm chamber with 154 workers reach 0.932 of the workers at
0.25 gd and 1.0 at 1 gd. The test asserts only the wide band (≥ 0.4 / ≥ 0.7). It uses the
existing `onExchange` test hook, so it does not touch the hash.

### 8. §k B4 closed by a data nudge

Owner decision, 2026-12-02: no band change, no change to the 18/20 rule, no fuel rule; nudge a
rule value instead. `colony.taskQuitPerEvaluationProb` **0.008 → 0.007** (`tuning.json`, range
0.004–0.02; Q16 459 in `allocation.ts`; commit `0239e5e`). This lengthens the mean in-nest task
bout from 125 s to 143 s and touches no stimulus or threshold. Result (Pass 6, 20 seeds, 40 gd):
B4 median **0.3987**, **19/20** in the wide band. No other row moved beyond seed noise. The value
is a design estimate with no measured source (numbers file §8).

### 9. Exit gate result (Pass 6, main `0239e5e` data)

Every judged row passes on the 20-seed `m1-colony` run (B1 7.10, B2 18.29, B3 3.33, B4 0.3987,
B5 0.285, B6 1.25, B7 0.349 / 0.401 / 0.251, B8 2.30, B10 1,675, all 20/20 except B4 19/20) and
on the three 8-seed cut scenarios (S1, S3, S4; P1–P4a; Q1–Q4). S2 is report-only (item 6) and B9
is proved by the sim test (item 7). The cut events stay at `whenWorkersAtLeastCount: 1000`.

- **`m1-colony-lean` is a plateau check only.** It reaches 327–428 workers at gd 32 on one third of
  the supply. The `m1-colony` bands B2–B8 do not apply to it, because by design it never reaches
  1,000 workers (Pass 5). `colony.ts` has no lean-specific band; the result is reported, not
  judged.
- **X1 (performance) is not met** and is not part of the passed gate (see open items).

### 10. Living scenarios enabled in the client

`LIVING_SCENARIOS_ENABLED` is `true` (`packages/app/src/client/scenario-table.ts`, commit
`199a700`). Every living id (`m1-colony`, `m1-colony-lean`, the cut and removal scenarios,
`bench-20k-living`) is accepted from `?scenario=`. The World dialog offers **only `m1-colony`**
("Living colony", en + sk; `packages/ui/src/world/world-choices.ts`, commit `6503606`). The lean,
cut, removal and bench scenarios are for the tools. No protocol, snapshot layout or input-log
version changed.

### 11. Open items (not blocking the gate)

1. **Activity factor about 2.7 against the 2.2 budget.** Wburn reads 76.5 µg per worker per game
   day (Pass 6; rest 28 µg), against the 62 µg budget of part 4.1. It is an implied value, not a
   per-ant reading. Candidates: nurses working non-stop and foragers (28 % of workers) at about
   3.5 × rest. Next step: a per-task mean factor from the physiology system.
2. **Nurse swing.** The nurse count still swings from 0 to about 400 of 1,500 workers within a game
   day. No band depends on it. The damping rule (nurse stimulus capped by the trips the prey store
   can fill) is recorded in numbers file D3.4 and deferred to M1 polish.
3. **20k living bench over the 10 ms WASM threshold.** `fm bench bench-20k-living --ants 20000
   --ticks 200 --warmup 100` measured 26.55 ms mean at load average 17 (Pass 5) and 44.2 ms at
   16–18 (Pass 4). Neither is an idle-machine number. The Rust/WebAssembly decision of §h stays
   open until X1 runs on an idle machine.
4. B8 is 2.30 against the 2.5–2.7 that D3.1 expected; the band holds. Not investigated.

## Addendum 2026-12-02: pre-deploy fixes (lane PREDEPLOY-SIM)

### 1. Superseded body text

- §a.3 and §a.4 with k = 1 and 3.5 trips per forager per game day are the original plan. As built:
  `loadMultiplier.sugarRatio` k = 2 (300 µg) and `preyRatio` k = 3 (450 µg), 5.3 trips per forager
  per game day. The 2026-11-30 table above records the numbers.
- §e quit probability `taskQuitProbPerEvaluation` 0.008 is now **0.007** (§8 above, `tuning.json`).

### 2. Famine floor (§c.5)

- A famine now also clears **`colony.famineMaxDurationGameDays` = 3 game days (21,600 ticks)** after
  it was set, with or without prey from outside. Before, a colony without prey kept the flag for
  ever, and with it its queen unfed (`queenHooks.hungry`, nurse.ts) and its nurses on late larvae.
  If a larva is still stalled and the store still low at the next update, the flag is set again from
  that tick. Value and derivation: numbers file D3.2 (dated 2026-12-02 line).
- New ledger word **`famineSinceTick`** (Uint32 per colony, `queen.ts`), hashed in COLONY after
  `famineIncomeNg`; set when the flag goes 0 to 1. `LEDGER_WORDS_PER_COLONY` is **17** (was 16). The
  hash change only reaches living scenarios; the toy and war goldens (`62dd5d6171510ed3`,
  `5c5b41aa8cca2385`) are unchanged. `updateFamine(colony, tick)` takes the tick.

### 3. No allocation in the living tick path

The living tick allocated (m1-colony 576 B per tick at 10x; `bench-20k-living` 70 KB per tick). Heap
numbers came from calls that V8 does not inline: a fractional deposit amount (`queueDeposit`), a
uint32 draw returned from `rand`, a sensed reading returned from `Fields.sample`, a founder's
wrapped birth tick passed to the larva visit, a typed-array view per tick in
`LayeredSpatialHash.order`, and Float64 census adds in cold code. They are now typed-array cells
(`Fields.depositAmount`, `sampleInto`, `randTo`, `randInto`, `AllocationState.bump`) or column
re-reads. Behaviour is unchanged (same hash). `zero-alloc.test.ts` probes the living colony too;
a small colony needs 4,000 ticks of warm-up before V8 optimises its per-ant code.


### Addendum 2026-12-03: X1 on an idle machine

`fm bench bench-20k-living --gate --max-ms 10`, load 0.01 before the run, Node 22.22.1, commit `a1a47cd`: 20,000 ants, 1,000 ticks after 1,500 warm-up ticks. Tick mean **14.08 ms**, p95 17.22 ms, max 23.0 ms. By stage (mean): decision 6.80, interactions 2.27, physiology 1.77, movement 1.67, sensing 0.82, intents 0.34, colony 0.21, fields 0.18 ms. **X1 is not met** (limit 10 ms). Under §h this triggers the Rust/WASM prototype; the decision itself is still open.

## Addendum 2026-12-03: Rust/WebAssembly decision (architect review of X1)

**Decision.** No Rust/WebAssembly prototype now. Run a time-boxed JavaScript pass first (option
b), keep the 10 ms Node target (no relaxation), and measure the browser worker tick directly.
The §h rule "if the target is missed, prototype WASM" is deferred, not dropped: it comes back with
the conditions in part 5. The spec ties the final WASM decision to the end of M1 (spec §14,
plan §1), so the owner confirms the deferral (part 6).

### 1. Where the 14 ms goes (profile, 2026-12-03)

`node --cpu-prof` on `fm bench bench-20k-living --ants 20000 --ticks 1000 --warmup 1500`, main
`195a996` (sim code as `a1a47cd`), load 0.39 before and 1.43 after the run. With the profiler
on, the tick mean was 15.35 ms (decision 7.25); the shares below are applied to the idle
14.08 ms run. A census of the same scenario and seed (deterministic, so the same states; every
50th tick over ticks 1,500–2,500) gives the mix the costs come from:

| Slots (mean hwm 45,828) | Count |
| --- | --- |
| Brood (never decide) | 24,437 |
| Foragers on the surface: RETURN_EMPTY / RETURN_LOAD / SEARCH / FOLLOW / FEED_AT_SOURCE | 7,184 / 2,379 / 1,413 / 92 / 115 = **11,183** |
| Foragers in the nest: UNLOAD / LEAVE | 404 / 66 |
| Nurses: GO / SEEK / FETCH | 4,854 / 1,521 / 1,017 = 7,392 |
| Idle REST / MILL | 1,758 / 302 |

Decision (6.80 ms) splits as:

| Part | Share of decision | ms | Per ant |
| --- | --- | --- | --- |
| Forage decide, all states (11,650 foragers) | 53 % | 3.6 | 0.31 µs |
| … of which `#explore` (1,505 SEARCH/FOLLOW) | 22 % | 1.5 | **≈ 1.0 µs** |
| … of which `#goHome` (9,563 RETURN_*) | 17 % | 1.2 | 0.12 µs |
| Nurse decide (7,392) | 20 % | 1.3 | 0.18 µs |
| Allocation (`allocation.ts`, scan of all 45,828 slots, 1/10 evaluated) | 17 % | 1.2 | — |
| `#decideLiving` loop and dispatch (45,828 slots, 24,437 of them brood) | 9 % | 0.6 | — |

Outside decision, `#move` costs about 0.09 µs per mover, and the staggered systems (allocation,
physiology, brood, death) each scan all 45,828 slots every tick to act on one tenth of them.

**Reading.** The overrun is mostly algorithmic, not arithmetic:

1. **Population mix.** §h budgeted about 4,600 surface foragers (23 % of adults) and nest
   behaviour for movers only. The bench has **11,183 on the surface (53 % of 21,000 workers)**,
   64 % of them in RETURN_EMPTY after the 150 s search limit (`forageSearchMaxS`; the bench's
   one pile never runs empty), plus 7,392 working nurses. About 19,500 workers run a decide
   every tick, against 4,600 surface foragers plus the nest movers in the table. That alone
   explains most of decision at 6.8 ms against the 2.6 ms of the §h rows.
   `m1-colony` runs at about 28 % foragers (addendum 2026-12-02, item 11.1), so the bench is a
   stress mix, not the play mix. It stays as it is: tuning the bench to pass would hide cost.
2. **Scans over brood.** Every per-tick system walks the full high-water mark, which is more
   than half brood. Decision, movement and interactions dispatch only to workers, and the
   staggered systems test `due()` (two `%`) on every slot to act on 1 in 10.
3. **Per-ant kernels are already tight**, except `#explore`. 0.1–0.3 µs per ant is a few hundred
   cycles including field samples, two murmur draws and an `atan2Bam`; WASM gains little there.
   `#explore` at about 1 µs per searching ant is 8× `#goHome` and needs a line-level look.

### 2. Budget: what the speeds need

- 1× runs 10 ticks per second, so a tick has 100 ms of wall time. 3× has 33 ms, 10× has 10 ms.
- §h's "browser ≈ 2.5× Node" is an M0 estimate that was never re-measured. With it, 14.08 ms in
  Node is about 35 ms in a browser worker.
- **1×** fits easily (about 35 % of one worker core).
- **3×** is the binding case: spec §13 sets ≤ 25 ms at 1× "so 3× fits in real time". 35 ms is
  over the 33 ms of a 3× tick, so at 20,000 ants 3× would run at about 2.8× real speed with no
  headroom for GC. The 10 ms Node target is exactly this case (25 ms browser = 75 % duty at 3×).
- **10×** depends on reduced detail (ADR-003): only far agents step every fifth tick, and the
  O(hwm) scans, the hash rebuild and the fields run every tick. Measured against 1× in the same
  run (part 7): 0.86 of the 1× tick with the default focus (whole surface near, nest far) and
  0.43 with the focus on one chunk. From the idle 14.08 ms that is about 12.1 and 6.1 ms in Node,
  or 30 and 15 ms in a browser, against 10 ms of wall time per 10× tick. So at 20,000 ants 10×
  delivers about 3.3× to 6.7× today. At the 10 ms target the one-chunk case lands at about
  4.3 ms Node, about 11 ms browser: 10× needs the target as much as 3× does. 10× real time at
  the cap also needs a focus the client actually narrows (default `DEFAULT_FOCUS_MAX_CHUNK`).
- **Relaxing the target is not justified.** A 20 ms Node target (the plan §8 risk row says
  "M1 over 20 ms") would mean about 50 ms per tick in a browser, so 3× could not reach real time
  at 20,000 ants, against spec §13. The plan row and §h disagree; §h's 10 ms wins, and the plan
  row should be corrected (developer or coordinator, plan owner).
- **Mitigation, not relaxation:** 20,000 is the cap across all colonies (spec §13), and
  `m1-colony` plateaus at about 1,675 (B10, 40 game days). Play reaches 20,000 late, if at
  all, in M1–M2. The bench guards the late game.

### 3. Options

| Option | Expected tick | Cost | Risk |
| --- | --- | --- | --- |
| **(a) Rust/WASM prototype now** | Full sim port at 1.5–2× per kernel: 7–9.5 ms. Decision only: 14.1 − 3.4 = 10.7 ms at best (Amdahl: decision is 48 % of the tick; the rest is spread over seven phases). | The sim is 13,836 lines of source (no tests). A useful prototype moves the column store into a `WebAssembly.Memory` and ports at least forage decide, movement and `Fields.sampleInto`: 1–2 weeks; full port months, with a TS reference kept for cross-checks. New toolchain in CI (cargo, wasm target), CSP gains `'wasm-unsafe-eval'` (`_headers` has `script-src 'self'` today), ADR-004 snapshot copy reads from WASM memory, the `TaskRegistry` closures become a Rust dispatch. | Bit-identical hashes need every `Math.fround` and table lookup mirrored (ADR-002 §3 already allows `f32`, bans `mul_add` and relaxed SIMD). Two implementations of every rule while balance work continues (M2, M3) doubles the cost of every sim change. The per-ant state machines branch per ant, so SIMD barely applies. |
| **(b) JS pass, time-boxed** | 14.1 → about 11–12 ms with hash-preserving changes; about 9–10.5 ms if one behaviour-changing cadence item is accepted. | 3–4 developer days (sim lane). | Low. Hash-preserving items need no golden update; the cadence item needs `pnpm golden:update`, the emergence gate and `fm colony` re-run. |
| **(c) Relax to 20 ms** | — | none | Breaks the 3× promise of spec §13 at the cap (part 2). Rejected. |

### 4. The JS pass (option b), in order

Each item lands with the bench numbers (idle machine, load quoted) and the golden hash check.
Stop when the bench is ≤ 10 ms or at the end of the time box.

1. **Hash-preserving: an active-worker list.** Build an ascending list of slots with
   `stepDt > 0` that are workers and not IDLE/REST once per tick (in the step pre-pass or
   the sensing rebuild, which already walks every slot). Decision, movement and interactions
   iterate the list instead of 45,828 slots. Ascending order keeps the hash. Expected 0.8–1.2 ms
   (the dispatch loops in decision and interactions, the brood tests in `#move`).
2. **Hash-preserving: strided stagger.** With dt = 1 for every slot (1× and 3×, or no far
   agents), `due(i, tick, 1, n)` is `(i + tick) % n === 0`, so allocation, physiology, brood
   and death can loop `i = (n − tick % n) % n; i += n`. At 10× keep the full scan (dt up to 5).
   Visit order is unchanged. Expected 0.4–0.8 ms.
3. **Hash-preserving: `#explore`.** Find why a searching forager costs 1 µs (line-level
   profile; suspects: the no-entry and food `fieldChunkCount` checks and samples on every tick,
   the refused/scout tests, a deopt). Expected 0.5–1 ms.
4. **Behaviour-changing, needs approval: decide cadence for straight walkers.** `#goHome` and
   nurse `walker.steer` re-steer every tick toward a fixed vector. Re-steering every second tick
   with `dt`-scaled turn limits (the same maths as reduced detail) halves 9,563 + about 5,000
   calls. Expected 0.8–1.2 ms. Changes the hash; needs a golden update, the emergence gate and
   the §k bands re-run, so it goes last and only if 1–3 leave the bench over 10 ms.
5. **Measure the browser.** Add the `bench-20k-living` mean tick to the browser perf report that
   X1 already asks for (§k X1, "browser perf e2e reported") in Chromium and WebKit, to replace the
   2.5× estimate. On this host only CPU ms per tick are meaningful (CLAUDE.md).

Not in the pass: changing the bench mix, the search limit or other balance values to save time.
Those are game-design questions (the empty-return share is worth a look in the next balance pass
for its own sake).

### 5. When WASM would pay off

All of these must hold before a WASM prototype is started:

1. The JS pass (items 1–3, and 4 if approved) is done and `bench-20k-living` is still over
   10 ms on an idle machine, or the measured browser tick is over 25 ms at 20,000 ants.
2. A kernel micro-prototype (forage decide plus `sampleInto` and movement on the shared column
   memory, one call per phase, same hash as TS) shows **at least 2× per ant** against the JS
   kernel after the JS pass. Below 2×, a full port cannot reach 10 ms from 12 ms once boundary
   and copy costs are paid.
3. The sim rules are stable enough that a second implementation is not rewritten each milestone:
   at the earliest after the M2 balance pass, better at M3 entry, when the ecosystem systems add
   load and the pay-off is larger.
4. The owner accepts the CSP change (`'wasm-unsafe-eval'`) and a Rust toolchain in CI.

Re-check points: after the JS pass; after M2-E (`bench-20k-nest`, ≤ 1 ms over
`bench-20k-living`, ADR-006 Summary row 10); at M3 entry.

### 6. Owner choice

The spec makes the WASM decision a milestone decision, so the owner confirms:

- **Deferral of WASM** in favour of the JS pass (recommended), or a prototype now per §h.
- **Item 4** (cadence change, new golden hash): allowed or not.
- Until the pass lands, 3× at 20,000 ants may run slightly under real time in browsers; normal
  play is far below 20,000 ants.

### 7. Measurements

- Profile and census: as part 1. Census and the 10× runs used throwaway scripts outside the repo
  that call `createScenarioSim` and step `bench-20k-living` (seed 1, 1,500 warm-up ticks).
- 1× against 10× (`world.reducedDetail = true`), 600 ticks each in one process, main `195a996`,
  load 3.0 before and 2.8 after (a developer lane was running): 1× mean 20.70 ms, 10× default
  focus 17.83 ms, 10× focus on chunk (9, 9) 8.95 ms. Only the ratios are used; the absolute
  numbers are load-inflated (CLAUDE.md: 3–10× under load).
- The X1 bench itself was not re-run for this addendum; 14.08 ms (idle, previous addendum) is
  the base. A run at load 6.8 gave 24.3 ms, which shows again why only idle numbers count.
- `fm bench` has no speed option; adding `--reduced-detail` (and a focus) to it is part of item 5
  of the pass, so the 10× ratio becomes a reported number.

### Addendum 2026-12-09: owner decision on X1

The owner chose the architect's recommendation (addendum 2026-12-03, `ee14b05`): **no Rust/WebAssembly prototype now**; a JavaScript performance pass on the tick first, with the 10 ms target kept. The owner also **allowed step 4**: straight walkers (`#goHome`, nurse steering) re-steer every second tick. That step changes the hash, so it lands as its own commit with a deliberate `pnpm golden:update`, the emergence gate and the §k bands on `m1-colony` re-run. WebAssembly is reconsidered after the pass, after M2-E (`bench-20k-nest`) and at M3 entry, against the four conditions in the 2026-12-03 addendum.

### Addendum 2026-12-13: WASM decision closed

The owner stopped WASM on 2026-12-13 (JavaScript only, no Rust in the repo or CI); the conditions of part 5 above no longer trigger a prototype. See ADR-013, addendum 2026-12-13.

### Addendum 2026-12-09: the X1 JavaScript pass (PERF-JS)

Lane `perf-js`, Node 22.22.1, `fm bench bench-20k-living --ants 20000` (1,000 ticks after 1,500
warm-up ticks), run commit by commit on the same host. Only Claude lanes were running; the 1-minute
load was 0.8 to 1.1 in every row (my own bench runs make up most of it; `vmstat` showed 97 % idle
between runs). Run-to-run spread on this host is about 0.2 ms, and one later run read 9.14 ms at
the quietest moment, so the rows are the typical value.

| Stage | Commit | Tick mean (ms), two runs | Change | Hashes |
| --- | --- | --- | --- | --- |
| Baseline | `b686d3a` | 14.29, 14.12 | | |
| 1. Active-worker list (movement, interactions) | `0c1b7a3` | 13.57, 13.33 | -0.7 | unchanged |
| 2. Strided staggered systems at dt = 1 | `c941e76` | 11.86, 12.20 | -1.4 | unchanged |
| 3. `#explore` | no commit | | 0 | |
| 4. Walker steer cadence 2 | `7d841d2` | 11.00, 11.16 | -1.0 | **moved** |
| 5. `fm bench --reduced-detail` | (tools only) | 10.86, 10.85, 11.35 | 0 | |

By stage at step 4 (mean ms, from 14.08): decision 6.80 to 4.35, interactions 2.27 to 1.65,
physiology 1.77 to 0.59, movement 1.67 to 1.09, sensing 0.82 to 0.77, intents (the step pre-pass)
0.34. **X1 is still not met on an idle machine: typically 10.8 to 11.0 ms mean, p95 13.5 ms**
(the first run after a few quiet minutes read 9.14 ms and, on the final commit, 9.77 ms with p95 12.3 ms, so the gate passes from a cold idle machine and fails when benches run back to back; the CPU clock or a neighbour on this host is the likely cause, not the code). The gate `--max-ms 10` fails more often than
it passes. The pass took the tick from 14.1 to about 10.9 ms (-23 %); the last 0.9 ms needs a
further decision, see "What is left" below.

**1. Active list.** `AntSystem.active` (`ants.ts`) is an ascending `Int32Array` of the slots with
`stepDt > 0` that are not a resting IDLE ant (brood, queen and corpses rest). The decision phase
builds it while it already walks every slot, after allocation (registered before the ant systems
in the same phase, and the only system that wakes resting ants before the walk). Movement and
interactions iterate it and still test each ant, because a task can change in between, so the list
is a superset of the full-scan set. The test `active-list.test.ts` checks, at the start of the
movement and interaction phases over 400 ticks of `m1-colony` and `m1-colony-lean`, that the list
is ascending, below the high-water mark, and contains every slot the full scan would visit.
The gain is smaller than the architect's 0.8 to 1.2 ms because the decision loop still walks all
45,828 slots once.

**2. Strided scans.** `dueStart(tick, n) = (n - tick % n) % n` is the first slot with
`(i + tick) % n === 0`. Allocation, physiology, brood and death start there and step by `n`
unless `ctx.reducedDetail` (then the full scan with `due()` stays, as trophallaxis already did).
Same visit order, same hashes. Physiology fell from 1.77 to 0.6 ms at 1x; at 10x it is still
1.6 ms because of the full scan (a candidate: stride when no slot has dt > 1).

**3. `#explore`: no anomaly, no change.** The profile of 2026-12-03 priced `#explore` at about
1 microsecond per ant by dividing by 1,505 searching ants. The census behind that count labelled
the states wrongly: `ForageState.SEARCH` is **about 7,000** ants per tick (FOLLOW about 400,
`RETURN_*` about 7,200 and `FEED_AT_SOURCE` about 440), measured again with a state census over
`taskState` of `bench-20k-living` at ticks 1,500 to 1,700. Timing every call with `hrtime` (about
50 ns of overhead per call) gave SEARCH 205 ns, FOLLOW 329 ns and `#goHome` 257 ns, so a searching
ant costs the same as a returning one: 0.15 to 0.3 microseconds. A line-level profile
(`node --cpu-prof` on an unminified esbuild bundle) is flat: no field sample, table lookup or
`Math.floor` stands out, and `--trace-deopt` shows no deopt loop in `#explore` (3 `overflow` exits in
1,800 ticks). Repeated OSR exits in `bytes` (the hasher), `#evaluate` (allocation) and one `run` cost
well under 0.1 ms per tick. There was nothing to fix, so there is no step-3 commit.

**4. Cadence (owner-approved on 2026-12-09).** `ant.walkerSteerCadenceTicks` (tuning.json, schema
integer 1..5, unit Ticks, default 2; 5 because `sqrtDtQ8` has six entries). `AntSystem.#goHome`
(forage `RETURN_*` and the toy `RETURN_*`) and `NestWalker.steer` return early on the ticks where
`(slot + tick) % cadence !== 0` and otherwise run with `dt = cadence` when the step's own dt is 1
(reduced-detail far steps keep their own dt). The turn limit (`returnTurnMaxBam * dt`), the noise
(`sqrtDtQ8[dt]`) and the `#goHome` timer use the whole interval, the maths of a reduced-detail step.
`NestWalker` is shared, so the nurse, the idle MILL/FEED walk and the undertaker re-steer at the
same cadence; `#steerInNest` (forager LEAVE/UNLOAD) and the random walkers (`#explore`) do not.
Movement runs every tick. Test: `steer-cadence.test.ts` (heading changes only on due ticks;
fails without the change), and the validator range in `data.test.ts`.

| Hash | Before | After |
| --- | --- | --- |
| trail-toy seed 7, 3000 ticks (`golden:update`) | `62dd5d6171510ed3` | `83a14c0e207e2761` |
| war-duel seed 7, 6000 ticks (`golden:update:war`) | `5c5b41aa8cca2385` | `f20547a504d04c2f` |
| m1-colony seed 3, 3000 ticks | `38410d045b54249c` | `177af6b52a35b9dc` |
| bench-20k-living seed 1, 20,000 ants, 800 ticks | `df99f97e729a8517` | `3cdc4c29dd27d4b9` |

Every scenario's data hash moves (a new tuning key), so the `m2-load.test.ts` pins were updated.
The `activity-factor` milling test now turns trophallaxis off: with the new walk the milling ant
met a neighbour and gave away crop, which the test does not measure.
Two more test pins moved with it: `golden-layout.test.ts` (layout-1 equivalence hash of the golden
run, `d2142ce7e94c2c4d` to `18cf6edf3f9d4ff2`) and the warm-up of `zero-alloc.test.ts` (900 to 1,200
ticks: with half the `#goHome` calls V8 kept boxing doubles until about tick 920, and the steady state
is still zero allocation; the mutant probe is unchanged).

Gates after step 4 (host mostly busy with the runs themselves):

- `fm colony m1-colony --seeds 20 --days 40 --jobs 6 --gate`: exit 0. B1 7.1, B2 18.4, B3 3.43,
  B4 0.44 (18/20 in the wide band), B5 0.288, B6 1.24, B7 0.347 / 0.400 / 0.260, **B8 2.31 (20/20,
  the band passes; the 2026-11-30 log had it failing at 2.91)**, B10 1,684 (20/20). 25 min.
- Cut scenarios (8 seeds, 32 gd, `--gate`): `m1-sugar-cut` S1 1.46, S3a 0.033, S3b 0, S4 1.54
  pass (S2 info 0.087); `m1-protein-cut` P1 0.118, P2a 0.052 (5/8), P2b 0, P3 0.033, P4a 0 pass;
  `m1-queen-removed` Q1 0, Q2 3.72, Q3 0.889, Q4 0.429 pass. All exit 0.
- `pnpm test:emergence`: PASS (two-sources, ratio15 and ratio3 gates 20/20).

**5. `fm bench --reduced-detail [--focus cx0,cy0,cx1,cy1]`.** After the unchanged 1x warm-up it
sets `world.reducedDetail` and, with `--focus`, the near rectangle on the surface (what a logged
`speed 10` and `focus` intent do). Measured at the same commit (mean ms, load about 1.3):

| 20,000 ants | Tick mean | p95 |
| --- | --- | --- |
| 1x | 10.86 | 13.5 |
| 10x, whole surface near (the default focus; the nest is far) | 10.79 | 13.95 |
| 10x, focus chunks 2,2,2,2 (most of the 5 x 5 chunk surface) | 10.09 | 12.9 |
| 10x, focus chunks 0,0,0,0 (a corner, nearly all far) | 7.50 | 10.4 |

At 10x a tick has 10 ms of wall time, so 10x at 20,000 ants runs at about real time only with a
narrow focus. Physiology is 1.6 ms at 10x against 0.6 ms at 1x (full scan kept).

**What is left (10.9 to under 10 ms).** Each item needs a decision or more work; none is in this
lane. (a) A decide cadence for the random walkers (`#explore` SEARCH, about 7,000 ants, 0.15 us
each): changes the hash and the search statistics, estimated 0.4 to 0.6 ms; needs the owner. (b) The
full scans of 45,828 slots (decision walk, hash rebuild 0.77 ms, step pre-pass 0.33 ms) are half
brood; a separate slot range or list for brood would remove about 0.7 ms but changes slot
assignment and so the hash. (c) Stride physiology at 10x when no slot has dt > 1. (d) Pile
rejection in `#pickup` (6 piles tested per searching ant, about 0.4 ms) with a grid or box.
Tried and dropped: hoisting the layer lookup in `SpatialHash.rebuild` and a no-far fast path in
`stepPrepass` (hash-identical, no measurable change). WebAssembly stays deferred (addendum
2026-12-03, part 5): the JS pass did not make the kernels the problem; the next re-check is after
M2-E.

### Addendum 2026-12-09: second JavaScript pass (PERF-JS2), X1 still 10.7 to 11.0 ms

**X1 measurement rule (set by the lead).** Wait until the 1-minute load is below 1, run
`fm bench bench-20k-living --ants 20000` three times back to back, and take the **median of the
three means** as X1. Quote `uptime` with each number. Never kill processes you did not start. On
2026-12-09 the 1-minute load never dropped below 1.0 (other lanes were running), so the numbers
below are the best this host gave, with the load quoted; compare only within a paired run.

Note: `fm bench ... --gate` prints two blocks (5,000 and 20,000 ants) and the gate reads the second;
use `--ants 20000` for one run.

| Step | Result |
| --- | --- |
| (d) Pile rejection in `#pickup`, `50fbe44` | **Landed, hash-identical** (all golden pins, m1-colony seed 3 `177af6b52a35b9dc`, unchanged; `pnpm test` of `sim` and `tools` 852 passed). `WorldTables.pileNear(x, y)` reads a 64 x 64 grid (`#pileCells`, cell = longest map side / 64, derived from the pile rows, not hashed or saved, rebuilt by `addPile`); a false answer means no pile disc contains the point, so `#pickup` returns before its pile loop. The test `world.test.ts` checks it never rejects a point inside a disc and rejects over 90 % of far points. X1 before (main `476d9c0`) 10.81, 10.82, 10.82 (median **10.82**, load 0.94 to 1.08); after 11.20, 10.70, 10.87 (median **10.87**, load 0.95 to 1.5, cadence key at 1 so only the grid differs): **no measurable change**. The estimate of 0.4 ms was too high: six distance tests per searcher cost under the 0.2 ms noise. 10x, one pair: 10.02 ms before, 10.48 after (noise; load 0.8 to 1.1). |
| (c) Physiology stride at 10x | **Not done.** Striding is valid only when no slot has `stepDt > 1`. At 10x a slot is far (dt up to 5) when it is off the focused layer or outside the focus rectangle, and in every living scenario the nest layers are far from the surface focus, so the condition is false on every tick of the measured 10x run (and on any run with a populated nest). The stride would be hash-preserving but never taken. |
| (a) Random-search steer cadence, `0535c9f` on branch `lane/perf-js2` (**not merged**) | **Implemented, measured, not landed.** `ant.searchSteerCadenceTicks` (schema 1..5, Ticks, default 2) made `#explore` SEARCH skip the draw, no-entry probe and trail detection on the off ticks (timer still runs every tick), noise scaled by the interval. A counter probe confirmed it: about 8,000 SEARCH calls per tick, half returned early. Paired 20k A/B, key 1 against 2, three alternations, load 0.95 to 1.5: tick 11.20 / 10.70 / 10.87 against 11.07 / 10.90 / 10.95 (median 10.87 against 10.95), decision phase 5.41 / 5.12 / 5.22 against 5.33 / 5.24 / 5.28 ms. **No gain.** The search ant's cost is memory traffic on the slot's columns, which movement reads next anyway, not the steering arithmetic. Landing it would move every golden hash and need the 25-minute colony gate, the three cut scenarios and the emergence gate for nothing, so it was not landed and the hashes are unchanged (trail-toy `83a14c0e207e2761`, war-duel `f20547a504d04c2f`, m1-colony `177af6b52a35b9dc`, bench-20k-living `3cdc4c29dd27d4b9`). The branch keeps the code and its tests for the owner to reconsider. |

**Conclusion.** The decision phase (5.1 to 5.4 ms, about 45,800 slots walked once, half of them
brood) is bound by per-slot memory traffic, not by per-ant arithmetic, so further cadence and
reject tricks do not move X1. What is left is option (b) (take brood out of the walked slot range,
about 0.7 ms, changes slot assignment and hashes; **not approved**) or a layout change (fewer
columns touched per slot). X1 stays at 10.7 to 11.0 ms mean with the gate passing only from a cold idle machine.

### Addendum 2026-12-09: CI-FIX-CADENCE (war gate G5 and Node 26 zero-alloc, both red since `476d9c0`)

**War gate G5.** `ant.walkerSteerCadenceTicks = 2` (`35d1651`) shortened the battle of
`war-symmetric-watch` to a median of 112 s from first contact (band 180-600 s; ADR-011 and
`docs/design/war-numbers.md`, bands unchanged). Bisected by switching each cadence off in turn: the
cause is `#goHome` (returners, and the carriers of raid loot); `NestWalker.steer` has no effect on
G5. Rule now: **`Ants` takes the cadence only when `stats.colonyCount === 1`**; a scenario with two
or more colonies (every war scenario) steers its straight walkers every tick, as before 35d1651.
Living-colony scenarios are single-colony, so `bench-20k-living` keeps the whole gain, and the
`trail-toy` and `m1-colony` hashes do not move. G5 is back to a median of 589 s (the same value
that cadence 1 gives; the band edge is 600 s, so the margin is small but deterministic).
`NestWalker.steer` still uses the cadence in war nests. Deliberate hash change
(`pnpm golden:update:war`): war-duel seed 7 6000 ticks `f20547a504d04c2f` -> `f7beaaa297ace49c`.
Test: `steer-cadence.test.ts` (a war-scenario returner changes heading on ticks a cadence would
skip). No tuning key or schema change was needed, so option (b) (per-scenario data override) was not used.

**Node 26 zero-alloc.** Root cause, found with the inspector sampling heap profiler on Node 26.14
(10.4 MB over 600 ticks, all in `Ants.#sense` with `Fields.sampleInto` inlined, growing with the
number of chunks): `v * (dt < 16 ? evap.kSmall[dt] : evapFactor(evap, dt))`. The ternary merges an
array double with the result of a call V8 does not inline, so the phi is tagged and Maglev boxes
the array double on every sample of a stale chunk. `sampleInto` now multiplies in each branch
(`if (dt < 16) v = fround(v * kSmall[dt]); else v = fround(v * evapFactor(...))`): identical
arithmetic, hash-identical, 10.4 MB -> 0 in the profile. The warm-up stays at 1200 ticks (it was
not raised again). Verified on Node v26.14.0 installed with `npm i node@26 --prefix ~/.tmp/...`
and put first on `PATH`: `vitest run packages/tools/src/zero-alloc.test.ts`, 5/5 passed (it failed
with the p90 of 6504 before the change). The pattern to remember: never let a double flow through a
phi with a non-inlined call result in the tick path.

## Addendum 2026-12-10: the queen walks in nests of several rooms (M2-BAL3, rule S2)

ADR-006 addendum "M2-BAL3 queen placement, rule S2" (2026-12-10) is binding for the queen in a nest
with more than one listed room, after founding. It changes these M1 rules there; in a one-room
nest (every M1 and legacy chamber) nothing changes and no hash moves:

| M1 rule | In a nest of several rooms |
| --- | --- |
| §c.3 "Placement. She is spawned in the QUEEN zone with speed 0 and is never re-evaluated." | She lives in the preferred BROOD room (ADR-006 §10.3). At most once per `climate.queenMinStayGameDays` (0.25, *des*), or at once when her room floods, she walks there cell by cell through the tunnels at `queenWalkSpeedCmS`. The walk state is in her `taskTarget` and `taskTimer` columns. Her `speed` column stays 0; the QUEEN system moves her |
| §c.3 "Egg position: a deterministic random point in the BROOD zone" (M2-E: the preferred BROOD room) | No egg while she walks (the accumulator holds one egg). Seated, the egg goes to a point of the room she sits in, with the same draws |
| 2026-11-30 addendum §2, "Hungry while `broodFed × 2 < queenBufferCapNg` and not in famine" | Also not hungry while she walks, so no nurse targets her during a walk. Priority, no claim and feeding credit are unchanged |
| §b.4 / ADR-006 §6.2, the QUEEN field seeds the QUEEN-tagged cells | The QUEEN field seeds the room she lives in (her destination while walking, her own cell if she sits in a tunnel). Nurses' GO steering by `Field.QUEEN` therefore leads to her |

Trophallaxis (§d), satiety, the laying rate and brake (§c.3, 2026-11-30 addendum §4.4), famine
(§c.5) and queen death are unchanged.

## Addendum 2026-12-10: the refuge room and demand-matched queen nursing (architect, lane `arch-m2x`)

ADR-006 addendum "M2-BAL3 review, the queen's nurses, the S1 limit and the M2 exit review"
(2026-12-10) changes two rows of the addendum above. Both apply only in a nest of several rooms:

| Rule | Change |
| --- | --- |
| "She lives in the preferred BROOD room" | She lives in the room `nav.queenTarget(row)` gives: the preferred BROOD room, or, when every BROOD room is flooded, the lowest-id dry room with QUEEN-tagged cells (as built in M2-BAL3) |
| 2026-11-30 addendum §2 "No claim" and "Priority" (decided, built by lane M2-NQ) | A nurse picks the queen first only while the portions already carried to her by her colony's GO nurses are below `cap − broodFed`. That total is recounted from the columns once per tick. The queen still takes no claim column, and one-room nests are unchanged. Reason: at the half-cap threshold one portion satisfies her, yet every SEEK nurse in the nest commits (seed 1, gd 26: 389 of 494 nurses for a 15 µg deficit) |

Correction to the numbers used against a cap in the S2 addendum: one egg costs 3,068 ng in the game
(`proteinPerEggUgPrey` 40 × 28/365, `lifeHistoryTotalNg`), and a portion is 15,000 ng. So at 400
eggs per game day the queen needs about 82 portions, not 800–1,000.
