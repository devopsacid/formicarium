# ADR-015: Predators, slice 1 (hunters, bird event, alarm avoidance, place tool)

- Status: Accepted (2026-12-21, architect, lane `predator-adr`). The owner questions in §12 do not
  block the lanes: each has a working default.
- Date: 2026-12-21
- Owner decisions (2026-12-21, binding):
  - **P1.** Predators enter through a **"Predators" on/off switch in Choose a world**. It is on by
    default in `garden`, `forest_floor`, `steppe` and `urban`, and off in `trail-toy`. A **player
    tool drops a predator anywhere**.
  - **P2.** Slice 1 has **hunting spiders, ground beetles, and birds as a daylight area event**.
  - **P3.** **Ant reaction:** victims die. Nearby ants lay alarm pheromone and avoid the area for a
    while (reuse the ADR-011 alarm). They do **not fight back** in slice 1.
- Values: this ADR fixes structure, formats, rules, budgets and ownership. Every balance number
  (speeds, radii, probabilities, densities, rates, times) comes from `docs/design/predators.md`
  (game-designer, lane `predator-design`, written in parallel) and is shown here as `W`. The
  sources are `docs/design/environments.md` §2.6, §3.5, §4.5 and §5.5, and spec §7 (ambush and
  roaming predators). The only constants set here are format bounds (row counts, caps, cadences).
- Sources (main `1bebd9b`):
  - ADR-001 (tick, 7,200 ticks per game day); ADR-002 §1, §5 to §7 and its addendum;
    ADR-003 §1 to §4, including "animals get their own store in M3 (`storeId 1`)";
    ADR-004 with all its addenda (protocol 7, snapshot layout 5, input log 5, compatible
    protocols); ADR-005 §3, §8 and §9; ADR-007 §2, §3.1, §6 and the addendum of 2026-12-13;
    ADR-008 §f (`die`, the outside hazard); ADR-011 §2.1, §2.3 and §3 (alarm field, conditional
    data hashing); ADR-012 §3 and the D-ENV and E-ENV addenda (the reserved `predators` block,
    `densityPerSquareMetreCount`, the `env-garden` golden, the bench pair).
  - Code:
    - `packages/sim/src/{store,sim,rng,death,ants,fields,spatial-hash,scenario,validate-intent,input-log}.ts`
      and `war/alarm.ts`;
    - `packages/data/src/canonical.ts`, `packages/data/schema/biome.schema.json`
      (`BiomePredatorDef`, "Reserved for M3.5"), and `biomes/*.json` (each has `"predators": []`);
    - `packages/protocol/src/{versions,snapshot-layout,input-log,save-format,messages,aggregates-v2}.ts`.
      `DeathCause.PREDATION` = 3 already exists, and so does the panel string `colony.cause.3`
      "Predators".
    - `packages/app/src/client/world-params.ts` (`?scenario=&seed=&ants=`) and
      `packages/ui/src/world/world-dialog.tsx`.
  - Running lanes: `lane/skip-event` (uncommitted in its worktree: `PROTOCOL_VERSION` 8,
    `COMPATIBLE_PROTOCOLS` [6, 7, 8], `skip.ts` with `SkipEvent` 0..19); `lane/activity-dock`
    (`packages/ui/src/hud.tsx`); `lane/predator-design`.

---

## Summary of decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Storage | **A second `ColumnStore`, the animal store (`storeId 1`)**, as ADR-003 §1 planned. It has its own registry `ANIMAL_COLUMNS` and a capacity of 64. Ids, generations, the free bitset and deferred spawn and free all come from the existing `ColumnStore`. It is not a new kind in the ant store. The bird is not an entity: it is one event record. Animals always step every tick (no far stepping). A skip to the next event changes nothing in the sim. |
| 2 | Determinism | New `SystemId`s: 30 PREDATOR, 31 PREDATOR_SPAWN, 32 BIRD, all with `storeId` 1 in the draw key. Integer movement uses the ADR-002 §1 displacement. The hunter state machine is WANDER → STALK → STRIKE → HANDLE → REST, with Q16 probabilities. Queries use the ant spatial hash plus a new box query. New hash and save section **ANIMALS, tag 14**, registered only when predators are on. |
| 3 | Switch | It is **a world flag of the run, not data and not an intent**. Bit 0 of `worldFlags` is PREDATORS. It is carried in `init`, in the FLG1 header (v6, byte 41) and in the save header (@62, the reserved u16). Each scenario's default is a non-hashed data field, `predatorsDefaultFlag`. A flag that is off leaves the run **byte-identical** to today: data hash, state hash and sections. |
| 4 | Data | New kind **`predators.json`**: animal profiles, the alarm reaction, place and spawn rules. It is hashed only when the flag is on. The biome `predators[]` block is filled (`animal`, `densityPerSquareMetreCount`, `eventsPerGameDay`). It is hashed as `[]` when the flag is off. **No new `tuning.json` section.** |
| 5 | Intent | `placePredator { animal, x, y }`, FLG1 record kind 8, 12 bytes. Static checks in `validateIntent`. The cap, a blocked cell and an active bird are refused at apply time and counted. |
| 6 | Snapshot | **Layout 6:** an animal block of 64 rows × 6 words after the aggregates. Aggregate words 656..671 hold the predator and bird summary. Render, render3d and inspect read only these. No new worker message. |
| 7 | Versions | `PROTOCOL_VERSION` 8 → **9** (after skip-event takes 8). `SNAPSHOT_LAYOUT_VERSION` 5 → **6**. `INPUT_LOG_VERSION` 5 → **6**. Entity layout 3, save format 1 and world objects 4 are unchanged. **Older saves and logs load, with predators off.** |
| 8 | Golden | trail-toy, war-duel, m1-colony, m2-nest and env-garden: **the hashes do not move**. The `.flg` files are rewritten format-only (header version words). A new golden `env-predators` is added. The gates pin predators off; a predators report runs alongside them. |
| 9 | Budget | The 25 ms bench gates and `bench-20k-nest` are untouched (predators off, hash-identical). With predators on, `bench-20k-terrain` may cost **at most +0.3 ms mean** in a paired run (CI fails over +1.0 ms), and the worst bird tick at most +1 ms. The nest layer gets no predator work. |
| 10 | Lanes | **PRED-P** (protocol contract) goes first, after skip-event. Then **PRED-S** (data, sim, tools), **PRED-C** (app, ui, e2e) and **PRED-R** (render, render3d) run in parallel. PRED-C and PRED-R work against a stub backend `stub:predators`. PRED-C does the real-sim wiring last. **PRED-E** is the exit. |

---

## 1. Entity storage and scheduling

### 1.1 Options

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| (A) New `Kind` in the ant store | The snapshot, ids and hash come for free | Every ant loop, the spatial hash, aggregates, allocation, `validateState` and the nest code would have to skip a new kind. Every `kind` test on the hottest path would need an audit, and a miss is a silent bug. Predators need columns ants lack (state, home, kills), which means an entity layout bump, which refuses every older save | Rejected |
| (B) Second `ColumnStore` (`storeId 1`, "animals") | This is ADR-003 §1's plan. `ColumnStore<S>` is already generic over its registry (`store.ts`). Ids with generation, lowest-free allocation and deferred spawn and free are reused unchanged. Ant loops are untouched. M3 prey can join the same store | Needs its own hash section and its own snapshot rows | **Chosen** |
| (C) Hand-written fixed table (like `FoodPiles`) | Smallest | Re-implements ids, generations and deferred free that (B) already has | Rejected |

### 1.2 The animal store

- `packages/sim/src/predators/store.ts`: `ANIMAL_COLUMNS` (append-only; the hash and save order),
  `ANIMAL_CAPACITY = 64` (a format bound equal to the snapshot rows, §6.2), and spawn queue 64.
  The registry is version 1 and is the ANIMALS section's `version` (§2.5).

  | # | Column | Type | Meaning |
  | --- | --- | --- | --- |
  | 1 | `gen` | u16 | generation (ADR-003 id rule: `id = gen · 2^18 + index`) |
  | 2 | `flags` | u8 | bit0 ALIVE, bit1 DYING, bit2 PLACED (dropped by the player) |
  | 3 | `kind` | u8 | `AnimalKind` (§6.3), equal to the profile's `kindId` |
  | 4 | `state` | u8 | `PredatorState` (§2.2) |
  | 5–6 | `posX`, `posY` | i32 | pu |
  | 7 | `layer` | u8 | always 0 in slice 1 |
  | 8 | `heading` | u16 | binary angle |
  | 9 | `speed` | u16 | 1/4096 cm per tick, current |
  | 10 | `timer` | u16 | ticks left in HANDLE or REST |
  | 11 | `cooldown` | u16 | ticks before the next strike may start |
  | 12 | `target` | u32 | full ant id (with generation), 0 = none |
  | 13–14 | `homeX`, `homeY` | i32 | lair point in pu (the spawn or drop point) |
  | 15 | `kills` | u16 | lifetime kills, saturating |
  | 16 | `killsSinceRest` | u8 | |
  | 17 | `bornTick` | u32 | spawn tick (the lifetime of placed predators) |

- **Spawn and free.** Spawns come from the scenario build (initial population, §4.4) and from the
  place intent (phase 1). `kill(i)` comes from a placed predator's lifetime (physiology). The
  store's `commit(tick)` runs in phase `commit` right after `ants.commit`, so rows born or freed in
  tick t are in the snapshot of t, as for ants.
- **The bird is not an entity.** At most one bird event is active per world. Its state is one
  record (§2.3) in the same section.

### 1.3 Phases (systems are registered only when the flag is on, appended after the existing systems of each phase)

| Phase | Work |
| --- | --- |
| 1 `intents` | `placePredator` handler: queue a spawn, or start a placed bird event (§5) |
| 2 `env` | bird scheduler and bird timers (§2.3) |
| 5 `decision` | hunter target scan and state changes (§2.2). It runs after the spatial hash is rebuilt in `sensing` |
| 6 `movement` | hunter movement (§2.4) |
| 7 `interactions` | strikes, bird catches, kills, alarm deposits (§3) |
| 8 `physiology` | lifetime of placed predators (`kill`) |
| 10 `commit` | `animals.commit(tick)` |
| 11 `publish` | aggregate words 656..671 (§6.1). The worker writes the rows (§6.2) |

### 1.4 Reduced detail and skip

- **Animals never go far.** They step every tick at every speed and ignore `focus`. There are at
  most 64, so the cost is negligible, and their behaviour stays the same at 1×, 3× and 10×.
  Far ants are still valid targets: their positions are stale between their own steps (ADR-003),
  which is deterministic.
- **Skip to next event** (`lane/skip-event`) is worker pacing, not an input. A skip never changes
  sim state, so predators need nothing from it. **Two new skip stops are exposed**, appended to
  `SkipEvent` after the skip lane's last value:
  - `BIRD` (20): `Agg.BIRD_STATE` goes from NONE to CIRCLING;
  - `FIRST_PREDATOR_KILL` (21): a latch, like `FIRST_EGG`, set when the summed predator kill
    counters first become greater than 0 in the run.

  Single kills do **not** stop a skip. Hunters may kill several foragers per game day, which would
  defeat the skip (owner question Q6).

---

## 2. Determinism

### 2.1 RNG

`SystemId` gains `PREDATOR: 30`, `PREDATOR_SPAWN: 31` and `BIRD: 32` (values are never reused).
The draw key is `systemKey(id, 1)`, with `storeId` 1 for the animals (ADR-002 §5).

| Draws | `entity` word | `draw` counter |
| --- | --- | --- |
| Hunter turn noise, strike success, retry turn | the animal's full id | 0, 1, … in code order per tick |
| Initial spawn | attempt index `k · 64 + a` (animal `a`, attempt `k`) | 0 = x, 1 = y |
| Bird check, centre pick, per-period catch | 0 (check and centre), the victim ant's full id (catch) | 0, 1 |

Results therefore do not depend on iteration order. Spawn uses `tick` 0.

### 2.2 Hunter state machine (`packages/sim/src/predators/hunter.ts`)

All values are integers: positions in pu, speeds in 1/4096 cm per tick, probabilities in Q16, and
times in ticks converted once at init (§4.3).

| State | Each tick | Leaves to |
| --- | --- | --- |
| 0 WANDER | Turn by triangular noise × `wanderTurnBam`. Beyond `rangeCm` from home, turn toward home (`atan2Bam`). Speed `wanderSpeedCmS`. Every `scanPeriodTicks`, on the slot stagger `due(i, tick, 1, n)`, scan for the nearest eligible ant within `detectRadiusCm` (§2.6) | STALK (target set) |
| 1 STALK | Heading `atan2Bam` toward the target, speed `stalkSpeedCmS` | WANDER if the target is not alive (`isAlive` with generation), is DYING, is off layer 0, or is beyond `loseRadiusCm`. STRIKE when within `strikeRadiusCm` and `cooldown` = 0 |
| 2 STRIKE | One tick, resolved in `interactions` (§3.1). Draw: hit if `(u >>> 16) < strikeSuccessQ16` | HANDLE on a hit (`timer = handleTicks`). STALK on a miss (`cooldown = strikeRetryTicks`) |
| 3 HANDLE | Stand still, `timer--` | `killsSinceRest + 1 ≥ killsBeforeRestCount` → REST (`timer = restTicks`, counter reset); otherwise WANDER |
| 4 REST | Stand still, `timer--` | WANDER |
| 5 | reserved (LEAVE, later) | |

- **Activity window.** Outside `[activeFromHour, activeToHour)` of the profile, a WANDER or STALK
  hunter goes to REST with `timer` = the ticks until the window opens. The hour is
  `floor((tick % 7200) · 24 / 7200)` (ADR-001).
- **Eligible prey:** `kind === WORKER`, layer 0, ALIVE and not DYING or CARRIED, and the colony is
  any colony. **Queens, gynes, males and brood are never prey in slice 1**, so a founding queen
  on the surface is safe (Q1).

### 2.3 Bird event (`packages/sim/src/predators/bird.ts`)

Record, in the ANIMALS section: `state` (`BirdState`: 0 NONE, 1 CIRCLING, 2 STRIKING, 3 LEAVING),
`kind`, `x`, `y`, `radiusPu`, `phaseTicks` (left in the phase), `strikeTimer`, `killsThisEvent`,
`eventsCum`.

- **Scheduler** (env phase, natural events only). The biome lists at most one area-event animal
  (validator). Once per game hour (`tick % 300 === 0`), inside the profile's daylight window, and
  only when `state === NONE`:
  - draw a Q32 Bernoulli with `p = eventsPerGameDay / activeHoursPerDay`, computed at init with
    the ADR-002 fixed-point helpers, so the mean is `eventsPerGameDay` events per game day;
  - on a hit, pick the centre: the k-th eligible surface worker in slot order, with k uniform over
    their count. This is one O(hwm) scan per event, not per tick.
  - If there is none, no event happens and nothing is counted.
- **Phases:** CIRCLING lasts `circleTicks` (the shadow warning, no effect on the sim). STRIKING
  lasts `strikeTicks`: every `strikePeriodTicks` the bird catches at most one victim, the nearest
  eligible worker within the radius, kept on a hit of `catchQ16`, and stops at `maxKillsCount`.
  LEAVING lasts `circleTicks`, then the state returns to NONE.
- **Placed bird** (§5): starts in CIRCLING at the drop point at once, ignoring the daylight window.

### 2.4 Movement

- The displacement is ADR-002 §1 (`COS_Q14`, round half up). At the world edge the hunter reflects
  as ants do.
- **Terrain** (biome runs): if the destination cell is blocked (a blocking feature kind, or water
  at or above the wading block depth, using the same S-TER query the ants use), the hunter does
  not move and turns ±16,384 BAM. The sign comes from a draw.
- Hunters do not use walk factors or slope speed (cost; the game-designer may ask for them in an
  addendum).

### 2.5 Hash and save

- **Section ANIMALS, tag 14, version 1** (`HashTag` uses 1–7, 9–13 and 16; 14 is free). Words:
  1. `hwm`, then each `ANIMAL_COLUMNS` column's bytes `[0, hwm)`, as ENTITIES does;
  2. the bird record (9 words);
  3. counters: `killsHunterCum`, `killsBirdCum`, `placedCum`, `placeRefusedCum`,
     `spawnShortCount` (initial spawns that found no cell), `lastKillTick` (`0xFFFFFFFF` = none).
- It is a `StateSection` with `read`, and it is **registered only when the flag is on**. With the
  flag off, the section list, every word and the hash are exactly today's.
- `restoreDerived` has nothing to rebuild: there are no derived predator structures.
  `validateState` gains checks for animal rows (gen, flags, kind is a known profile, position
  inside the world, layer 0, target is 0 or an id) and for the bird record (state ≤ 3, centre
  inside the world).
- The deposits a kill queues go through the existing FIELDS pending queue (hashed). The alarm field
  is one more field type in FIELDS when the flag is on.
- Kills use `DeathSystem.die(i, DeathCause.PREDATION)`. The existing per-cause counters (DEATH
  section, aggregates 84 + 3 and 104 + 3) count them, and `colony.cause.3` already shows them.

### 2.6 Spatial queries

- Reuse `LayeredSpatialHash` (4 cm buckets, rebuilt in `sensing`). PRED-S adds
  `collectInBox(layer, x0, y0, x1, y1, out, max)`: row-major buckets, ascending slot inside each,
  no allocation, stopping at `max` (the `queryScanMax` pattern).
- Schema maxima bound the cost: `detectRadiusCm` ≤ 40, bird `radiusCm` ≤ 100,
  `witnessRadiusCm` ≤ 40.
- Nearest means the smallest squared integer distance; ties go to the lower slot.

### 2.7 No allocation

The store, scan buffers (`Int32Array(256)`) and runtime tables are allocated at init. There are no
closures or objects per tick. `zero-alloc.test.ts` gains a row: `env-predators`, flag on, with a
bird event inside the window.

---

## 3. Kills and the ant reaction (P3)

### 3.1 A kill (interactions phase, hunters in ascending slot, then the bird)

1. `death.die(victim, PREDATION)`. If it returns false (already dying), the strike counts as a
   miss.
2. The body is eaten: `ants.kill(victim)` frees the fresh corpse at commit, so no corpse is left
   for the undertakers. Carried food is lost through `die`'s existing `foodLostNg`.
3. **Alarm:** queue `killBurstUnits` at the victim's position into the alarm field of the victim's
   colony. Then, for up to `witnessMaxCount` living workers of that colony on layer 0 within
   `witnessRadiusCm` (box scan order), queue `witnessDepositUnits` at each witness's position.
   This is how "nearby ants lay alarm" works. It writes only field deposits, never ant columns.
4. Increment counters and set `lastKillTick`.

The order is hunters in ascending animal slot, then the bird. Two hunters cannot kill one ant: the
first `die` sets DYING. This is ADR-002 §6's ascending pair-effect rule.

### 3.2 Avoid and flee (`packages/sim/src/ants.ts`, forage only)

- The alarm is **`PheromoneType.Alarm` (2), one field per colony**: ADR-011's field and its
  shape. When the flag is on, the scenario build passes it as an `extraTypes` entry (the war's
  mechanism, `fields.ts`). Without the flag, `fieldIndex` returns −1 and the new code costs one
  compare.
- **Avoid:** a living forager on layer 0, outbound or returning, computes an alarm turn exactly
  like `#noEntryTurn`, with `avoidAboveUnits` and `avoidTurnBam`. No-entry has precedence.
- **Flee:** an outbound forager (EXPLORE or FOLLOW, carrying nothing) whose stronger antenna
  reading is at or above `fleeHomeAboveUnits` switches to RETURN_EMPTY and goes home.
- **"For a while"** is the alarm's half-life. No entity column is added (entity layout stays 3),
  and nothing outlives the field.
- War scenarios (toy) keep ADR-011's RESPOND meaning of the same field. Predators need a biome,
  and war scenarios have none, so the two never meet.
- **No fighting back** (P3): ants never target animals.

---

## 4. Data

### 4.1 New kind `predators.json` (`packages/data/schema/predators.schema.json`, `schemaVersion` 1)

```jsonc
{
  "schemaVersion": 1,
  "maxLiveCount": W,                       // <= 64 (ANIMAL_CAPACITY)
  "animals": [
    { "id": "hunting_spider", "kindId": 1, "role": "hunter",
      "bodyLengthMm": W, "wanderSpeedCmS": W, "stalkSpeedCmS": W, "wanderTurnBam": W,
      "detectRadiusCm": W, "loseRadiusCm": W, "strikeRadiusCm": W, "strikeSuccessProb": W,
      "strikeRetryS": W, "handleS": W, "killsBeforeRestCount": W, "restS": W,
      "rangeCm": W, "scanPeriodTicks": W, "activeFromHour": W, "activeToHour": W,
      "sources": { … } },
    { "id": "ground_beetle", "kindId": 2, "role": "hunter", … },
    { "id": "bird", "kindId": 3, "role": "areaEvent",
      "radiusCm": W, "circleS": W, "strikeS": W, "strikePeriodS": W, "catchProb": W,
      "maxKillsCount": W, "activeFromHour": W, "activeToHour": W, "sources": { … } }
  ],
  "alarm": {
    "field": { "typeId": 2, "halfLifeS": W, "diffusionD": W, "floorUnits": W,
               "chunkFreeSumUnits": W, "maxUnits": W, "brushMaxDepositUnits": W },
    "killBurstUnits": W, "witnessRadiusCm": W, "witnessDepositUnits": W, "witnessMaxCount": W,
    "avoidAboveUnits": W, "avoidTurnBam": W, "fleeHomeAboveUnits": W
  },
  "place": { "maxPlacedCount": W, "placedLifetimeS": W },   // 0 = a placed predator stays
  "spawn": { "minEntranceDistanceCm": W, "attemptsCount": W },
  "colony": { "outsideHazardScaleFraction": W }               // scales ADR-008 f.1's outside hazard when on
}
```

- **Validators:**
  - `kindId` values are unique, within 1..15, and equal protocol `AnimalKind`.
  - Each role has exactly its keys.
  - Speeds give at most 16 cm per tick, and `stalkSpeedCmS` ≥ `wanderSpeedCmS`.
  - `strikeRadiusCm` < `detectRadiusCm` < `loseRadiusCm`, and each radius is within the §2.6
    maxima.
  - Hours are in 0..24.
  - `maxPlacedCount` ≤ `maxLiveCount`.
  - **Rule test:** `alarm.field` equals `war.json` `alarm.field`. It is one pheromone with one set
    of numbers. Diverging needs an addendum here.
- `x-sourced` is set on the biology keys (body length, speeds, strike, handle and rest times),
  with sources per ADR-005 §4. Cadences and caps are *des*.
- `outsideHazardScaleFraction` exists so that turning predators on does not stack on the abstract
  outside predation hazard (ADR-008 §f.1, "M3 lowers the outside hazard … once real predators
  exist"). The value is the designer's.

### 4.2 Biome `predators[]` (fills the reserved `BiomePredatorDef`)

| Key | Type | Rule |
| --- | --- | --- |
| `animal` | string, required | an `id` in `predators.json` |
| `densityPerSquareMetreCount` | number 0..10, `Count` (the D-ENV name) | required for `hunter`, absent for `areaEvent`. Initial count is `round(density × world area in m²)` |
| `eventsPerGameDay` | number 0..10, `PerGameDay` | required for `areaEvent`, absent for `hunter`. At most one area event per biome |

- The sum of the initial counts must be ≤ `maxLiveCount − maxPlacedCount`.
- **No biome `schemaVersion` bump:** the block was reserved and empty in every file (ADR-012 §3.1
  "validated against nothing until M3.5"). Filling its item shape is the planned completion, not a
  change to data anyone has. The flag-off hash (§4.5) keeps every env hash, so no golden or save
  is affected.

### 4.3 Runtime conversion (`packages/sim/src/predators/runtime.ts`)

All conversion happens at init, never in a tick: S → ticks, CmS → 1/4096 cm per tick, Cm → pu,
Prob → Q16, the bird rate → a Q32 per-check probability, and Hour → tick-of-day bounds.

### 4.4 Initial population

The initial population is spawned in the scenario build, as queued spawns committed in tick 0.

- For each hunter entry, place it at uniform draws on the surface. A draw is accepted when the
  cell is walkable and at least `minEntranceDistanceCm` from every entrance; otherwise try again,
  up to `attemptsCount` times.
- A failure leaves the predator out and increments `spawnShortCount`.
- The home point is the spawn point.

### 4.5 The switch in data and in the data hash

- `scenario.schema.json` gains optional **`predatorsDefaultFlag`** (boolean, **`x-nohash`**):
  - `true` on `env-garden`, `env-forest`, `env-steppe` and `env-urban`;
  - absent (false) everywhere else, including `env-golden` and `bench-20k-terrain`.

  It is the client's default only. The hashed canonical JSON stays byte-identical.
- **`hashedDataFor(files, scenarioId, opts?: { predators?: boolean })`**, and the same `opts` on
  `canonicalDataFor`, `dataBytesFor` and `dataHashFor`:
  - off (default): today's object, except that the biome's `predators` is hashed as `[]`. That is
    the value every biome file holds today, so **every hash is unchanged**;
  - on: requires `scenario.biome`, otherwise throws. It hashes the biome with its real `predators`
    and adds `predators: stripNoHash(PREDATORS_SCHEMA, files.predators)`;
  - `DataFiles` gains `predators`.
- `legacy-canonical.json` and the legacy-hash tests must pass unchanged.
- **`tuning.json` gets no section:** every predator knob is in `predators.json`. A `tuning`
  section would need its own exclusion in all four branches of `hashedDataFor`. This follows the
  `war.json` precedent (ADR-011 §2.1).

---

## 5. Intent: `placePredator`

- **Protocol** (`intents.ts`): `{ kind: 'placePredator'; animal: number; x: number; y: number }`.
  `animal` is an `AnimalKind` (u8); `x` and `y` are surface pu (i32). Surface only: the payload
  has no layer.
- **FLG1 record** `LogKind.PlacePredator = 8`, payload 12 bytes:
  `u8 animal, u8 0, u16 0, i32 x, i32 y` (the `nestSite` shape). The reader throws on non-zero pad
  bytes. Codec: `packages/protocol/src/predators.ts`; record read and write in
  `packages/sim/src/input-log.ts`.
- **`validateIntent`** (static, refused as invalid):
  - the run's flag is off;
  - `animal` is not a profile of the run;
  - x or y is outside the world.
- **At apply** (phase 1; refused intents are counted in `placeRefusedCum` and change nothing
  else). An intent is refused when:
  - the cell is blocked or has water;
  - a hunter would exceed `maxLiveCount` (live plus queued);
  - a hunter would exceed `maxPlacedCount` placed;
  - a bird is dropped while a bird event is active.

  An accepted hunter spawns with PLACED, home = the drop point, state WANDER, and a heading from a
  draw. A bird starts a placed event (§2.3).
- **UI rate:** one intent per click or tap. No drag painting.

---

## 6. Protocol and client contract

### 6.1 Aggregate words 656..671 (snapshot layout 6; 672..767 stay reserved for M4)

| Word | `Agg` name | Meaning |
| --- | --- | --- |
| 656 | `PRED_ENABLED` | 0 or 1 (the run's flag) |
| 657 | `PRED_HWM` | animal rows to scan (≤ 64) |
| 658 | `PRED_HUNTERS_ALIVE` | |
| 659 | `PRED_PLACED_ALIVE` | |
| 660 | `PRED_KILLS_HUNTER_CUM` | all colonies |
| 661 | `PRED_KILLS_BIRD_CUM` | all colonies |
| 662 | `BIRD_STATE` | `BirdState` |
| 663 | `BIRD_KIND` | `AnimalKind` |
| 664, 665 | `BIRD_X`, `BIRD_Y` | pu |
| 666 | `BIRD_RADIUS_PU` | |
| 667 | `BIRD_PHASE_TICKS` | ticks left in the phase |
| 668 | `BIRD_EVENTS_CUM` | |
| 669 | `PRED_PLACE_REFUSED_CUM` | so the UI can say why a drop did nothing |
| 670 | `PRED_LAST_KILL_TICK` | −1 = none |
| 671 | reserved | 0 |

Player-colony kills by predators remain in the existing per-cause words (84 + 3 cumulative,
104 + 3 previous day).

### 6.2 Animal block (snapshot layout 6)

- It sits at slot byte **3,136** (after the 768 aggregate words): `ANIMAL_ROWS` 64 ×
  `ANIMAL_ROW_WORDS` 6 Int32 = 1,536 bytes. **`ENTITY_COLUMNS_OFFSET` 3,136 → 4,672**, and slot
  bytes are `ceil64(4672 + 18 × capacity)`. The `*V5` helpers freeze as before (ADR-004 addendum
  of the layout 5 bump).
- The row index is the animal slot index. Rows `[PRED_HWM, 64)` are zero.

  | Word | Content |
  | --- | --- |
  | 0, 1 | `posX`, `posY` (pu) |
  | 2 | `heading` (bits 0–15), `gen` (bits 16–31) |
  | 3 | `kind` (bits 0–7), `state` (8–15), `layer` (16–23), `flags` (24–31: bit0 ALIVE, bit1 PLACED) |
  | 4 | `kills` |
  | 5 | `timer` (ticks left in HANDLE or REST, for the inspect card) |

- The **worker** writes rows in its publish, through a sim export
  `writeAnimalRows(colony, rows: Int32Array): void`, and the sim writes the aggregates in phase 11.
  **Interpolation:** the renderer lerps rows alive in both slots with an equal `gen`, as for ants
  (ADR-004 §4).
- **Inspect** is client-side from the row (kind, state, kills, timer, placed). There is no worker
  round trip, and `INSPECT_WORDS` is unchanged. Picking is a nearest-row hit test in 2D. In 3D the
  ground ray is followed by the same test (ADR-012 §4.8).
- **Bird shadow:** both renderers draw a ground shadow at `BIRD_X`, `BIRD_Y` and `BIRD_RADIUS_PU`.
  It fades in during CIRCLING, is solid during STRIKING and fades out during LEAVING. The bird
  itself is optional art.

### 6.3 Enums (`packages/protocol/src/predators.ts`, ids fixed forever)

- `AnimalKind`: 0 NONE, 1 HUNTING_SPIDER, 2 GROUND_BEETLE, 3 BIRD. 4..15 are reserved for later
  predators (antlion, toad, lizard, gecko, woodpecker: not named yet).
- `PredatorState`: 0 WANDER, 1 STALK, 2 STRIKE, 3 HANDLE, 4 REST, 5 reserved.
- `BirdState`: 0 NONE, 1 CIRCLING, 2 STRIKING, 3 LEAVING.
- `WorldFlag`: `PREDATORS: 1`. Other bits must be 0; a reader refuses them as `version`.

### 6.4 The switch on the wire and in files

| Carrier | Change |
| --- | --- |
| URL | `?predators=1` or `?predators=0`. When absent, the scenario's `predatorsDefaultFlag` applies (from the client `scenario-table.ts`, which gains `predatorsDefault`; the existing drift test checks it against data). `worldSearch` always writes it for biome scenarios. For other scenarios it is dropped and forced off |
| `init` | `predators?: boolean`. Absent means false (old callers, replays). With `load`, the file decides; with `replay`, the log header decides. `true` on a scenario without a biome is a fatal `init` error |
| `ready` | `predators: boolean` (the run's flag after `init`, `load` or `replay`), so the UI shows the tool and the panel lines also after a load |
| FLG1 v6 header | Byte 40 becomes `u8 idLength` (ids are ≤ 255 bytes, so v5's high byte was always 0) and **byte 41 is `u8 worldFlags`**. Records and every other offset are unchanged. A v5 log reads as v6 with flags 0 |
| Save header | **@62, the reserved u16, becomes `u16 worldFlags`.** It must equal the embedded log header's flags; a mismatch is `corrupt`. Builds before this one refuse a non-zero @62 as `corrupt`, so they never misread a predators save |
| `fm` | `--predators on|off` on `run`, `save` and `bench`. The tools default is **off**, so gates stay reproducible. `replay` and `load` read the flag from the file |

### 6.5 Versions and compatibility

| Constant | Before | After | Why |
| --- | --- | --- | --- |
| `PROTOCOL_VERSION` | 8 (skip-event) | **9** | `init.predators`, `ready.predators`, the intent, layout 6 |
| `COMPATIBLE_PROTOCOLS` | [6, 7, 8] | **[6, 7, 8, 9]** | older files are a subset (below) |
| `INPUT_LOG_VERSION` | 5 | **6** | header byte 41, record kind 8 |
| new `COMPATIBLE_INPUT_LOGS` | — | **[5, 6]** | used by `readInputLog`, `InputLogWriter.resume` and `checkSaveHeader` |
| `SNAPSHOT_LAYOUT_VERSION` | 5 | **6** | the animal block, words 656..671 |
| new `COMPATIBLE_SNAPSHOT_LAYOUTS` (files only) | — | **[5, 6]** | a file holds no snapshot bytes. The `ready` handshake and the readers stay strict |
| `ENTITY_LAYOUT_VERSION`, `SAVE_FORMAT_VERSION`, `WORLD_OBJECTS_FORMAT` | 3, 1, 4 | unchanged | |

- **Loading older saves:** a protocol 6, 7 or 8 save has @62 = 0 (flag off). Its data hash equals
  the new build's flag-off hash (§4.5). It has no ANIMALS section, entity layout 3, input log 5 and
  snapshot layout 5, all accepted. It **loads and continues with predators off**. `resume` writes
  a v6 header with flags 0.
- The flag is **fixed for a run**: predators cannot be turned on in a loaded old game (Q7).
- **Fixture:** PRED-S records `packages/tools/fixtures/saves/env-garden-pre-predators.fmsave`
  with `fm save` on main **before** PRED-P lands, plus a sidecar holding the hash after 600 ticks.
  A test loads it on the new build and must reach the sidecar hash.

---

## 7. Golden replays and gates

| Fixture or gate | Effect | Action |
| --- | --- | --- |
| `trail-toy.flg` (`cfcf824cd9eee1f0`), `war-duel.flg`, the m1-colony log, `env-garden.flg` (`66689978bc35b7d6`) | **Hash unchanged** (flag off: same data hash, same sections). The bytes change in the header only (log version 6, protocol 9) | PRED-P rewrites them format-only with the writer. The sidecars are byte-identical, and a test asserts the four final hashes. A hash move is a bug |
| `m2-nest.fmsave` and the protocol 6 compatibility copy | unchanged, still load | none |
| **New** `env-predators.{flg,flg.json,script.json}` | A new tools scenario `env-predators` (biome `garden`, the `m1-colony` founders with surface workers, capacity ≤ 4,096, flag on), seed 7, about 6,000 ticks. Script: focus, one spider placed beside the main trail, one bird placed over the trail, speed 3× and 10× spans, a save point during HANDLE. It must contain at least one hunter kill and one bird catch | `pnpm golden:update:predators`, chained into `pnpm golden:update`. Node leg plus browser leg `e2e/predators-golden.spec.ts` (`@golden`, the hash from the sidecar) |
| Save-continue (`save-continue.test.ts`) | new variant `env-predators`, flag on, saves at the §7 ticks plus one during a bird STRIKING phase | PRED-S |
| `test:emergence`, the living gate, war, disease | toy or non-biome scenarios: unaffected | none |
| `test:emergence:env` (report only) | **pinned off.** A second, report-only row runs flag on | PRED-S |
| **New** `fm predators <scenario> --seeds 10` (`pnpm test:predators`) | kills per game day by kind, bird events per game day, colony survival at day N, flag on against off. **Report only** until the designer signs the bands in `docs/design/predators.md`; then an addendum turns it into `gate:predators` in `pnpm verify` and `full.yml` | PRED-S, then the designer |

**Recommendation:** every existing gate pins predators **off**. They prove the colony model and
must not move with predator balance. Predator behaviour gets its own golden and its own report.

---

## 8. Performance

- **Untouched:**
  - `bench-20k` and `bench-20k-nest` at 25 ms (the CI bench gate) and the 10 ms nest goal: these
    run flag off and are hash-identical, so their cost changes only by the `fieldIndex` compare
    in `ants.ts`;
  - the nest layer gets no predator work. Nest features are not cut for speed (ADR-013 addendum),
    and nothing here asks for it.
- **Flag on:** `fm bench-pair bench-20k-terrain bench-20k-terrain --baseline-no-predators`
  (flag off then on, ABBA, the ADR-012 terrain-ruling method).
  - Target **+0.3 ms mean total**, with the biome's own predator list and densities.
  - Expected cost: 64 animals or fewer with scans every `scanPeriodTicks`, which is about 0.01 ms.
    The forager alarm reads (two samples per surface forager step while the alarm field has
    chunks) are the main term, estimated at 0.1 to 0.25 ms at 20k ants.
  - Worst bird tick: at most +1 ms (the centre scan is O(hwm) once per event).
- **CI:** `tools/gate-bench.sh` adds the pair step and fails only over **+1.0 ms**, the median of
  3 rounds (the terrain step's three-times rule).
- **If over budget:** first gate the alarm read behind a per-colony "alarm chunks > 0" test (it
  exists, `fieldChunkCount`), then sample on the `due(i, tick, dt, 2)` stagger. Never cut a nest
  feature.

---

## 9. Lanes

| Lane | Agent | Scope | Files owned (exclusive while open) | Needs | Done when |
| --- | --- | --- | --- | --- | --- |
| **PRED-P** protocol contract | developer | §5 codec, §6 (enums, `Agg` words, layout 6 offsets, `*V5` freeze, the animal row codec `readAnimalRow`/`writeAnimalRow`, `init`/`ready` fields, FLG1 v6 header byte 41, save @62, the compatibility sets), `SkipEvent` 20 and 21 with their `SkipWatch` rules, `snapshot-v6` fixture; the readers in `sim/input-log.ts` accept log 5 and 6 (header only; no record kind 8 yet); the format-only rewrite of the four `.flg` goldens; ADR-004 and ADR-007 as-built addenda | `packages/protocol/src/{versions,predators(new),snapshot-layout,snapshot-view,intents,input-log,save-format,messages,skip}.ts`, `packages/protocol/fixtures/snapshot-v6/**`, `snapshot-v6-fixture.ts`; `packages/sim/src/input-log.ts` (version check only); `packages/tools/fixtures/golden/*.flg` (bytes only) | skip-event merged (protocol 8, `skip.ts`) | `pnpm check` and `pnpm e2e` green; four golden hashes unchanged; the pre-predator save fixture loads |
| **PRED-S** data, sim, tools | developer | §1 to §5, §7, §8. **Before PRED-P lands:** record the pre-predator save fixture on main | `packages/data/schema/{predators.schema.json(new),biome.schema.json,scenario.schema.json}`, `packages/data/src/{predators.json(new),biomes/*.json,scenarios-env.json,canonical.ts,index.ts}`, data validators and generated types; `packages/sim/src/predators/**` (new), `packages/sim/src/{scenario,ants,rng,sim,spatial-hash,validate-intent,input-log,physiology}.ts`, `packages/sim/src/save/{restore,validate-state}.ts`, `packages/sim/src/runtime/**`; `packages/tools/src/**`, `packages/tools/fixtures/{golden/env-predators.*,saves/env-garden-pre-predators.*}`; `package.json` scripts; `tools/gate-bench.sh` | PRED-P; values from `docs/design/predators.md` (until it merges, *des* placeholders marked `verify`) | §7 Node gates green; budget measured and recorded in an addendum here; `pnpm check` green |
| **PRED-C** app, ui, e2e | frontend-dev | URL and scenario table (`predatorsDefault` with the drift test), the World dialog switch (on, off, or hidden without a biome), `init` and `ready` plumbing, save host header flag, the **stub backend `stub:predators`**, the **Predator tool** (kind picker: spider, beetle, bird; disabled with a reason when off or in the nest view; keyboard and touch), the predator inspect card, panel lines (hunters alive, bird overhead, kills today from 104 + 3), activity-dock hint texts, skip-stop labels, i18n en and sk; **last:** real-backend wiring (`createScenarioSim({ predators })`, `dataHashFor(id, files, { predators })`, `writeAnimalRows`) | `packages/app/src/{client/world-params,client/scenario-table,client/sim-client}.ts`, `packages/app/src/worker/{sim-host,real-backend,save-host,replay-run,stub-factory}.ts`, `packages/app/src/worker/stub-predators-backend.ts` (new), `STUB_ID` in `world-params.ts` gains `predators`; `packages/ui/src/predators/**` (new: tool, kind picker, card), the tool group in `packages/ui/src/{hud.tsx,layout/phone.tsx}`, `packages/ui/src/{world/**,panel/**,inspect/**,i18n/en.ts,i18n/sk.ts}`; `e2e/predators*.spec.ts` | PRED-P; PRED-S merged for the last step only | e2e (Chromium) green for the switch, URL round trip, tool to intent (stub), save and load with the flag (real), golden browser leg |
| **PRED-R** render 2D and 3D | frontend-dev (art polish later by illustrator) | Sprites per `AnimalKind` and state in Pixi; the bird ground shadow; interpolation; hit test export; render3d instanced low-poly placeholders per kind on the height field, shadow decal, the same hit test; canvas text through `Renderer.setLabels` | `packages/render/src/predators*.ts` (new) plus its hook in `renderer.ts`; `packages/render3d/src/predators*.ts` (new) plus its hook in the 3D view | PRED-P (`snapshot-v6` fixture, `stub:predators`) | unit tests on the fixture; a Chromium pixel check that a stub predator and a shadow are drawn, both themes |
| **PRED-E** exit | developer, plus `tester`, `code-reviewer`, `tester-ui` | full `pnpm verify`; mutants on the hunter states and the alarm turn; three-browser golden; screenshots in `/home/claude/share/formicarium-m0/predators/`; an as-built addendum here | none (review) | all of the above | verify record passes; owner look |

**Order:** skip-event, then PRED-P (about one day), then PRED-S, PRED-C and PRED-R in parallel.
PRED-C's real wiring comes after PRED-S merges, then PRED-E.

**Stub plan:** `stub:predators` (app worker stub; dev and e2e builds only) answers `ready` with
`predators: true` and writes layout 6 slots. It shows:

- two spiders on circles, cycling WANDER → STALK → HANDLE → REST every 200 ticks;
- one beetle on a line;
- a bird event every 300 ticks (CIRCLING 50, STRIKING 50, LEAVING 50) that raises
  `PRED_KILLS_BIRD_CUM`.

Each `placePredator` adds a PLACED row at the drop point, up to 4, and then raises
`PRED_PLACE_REFUSED_CUM`. This lets PRED-C and PRED-R finish everything except the real-sim legs
before PRED-S lands.

**Shared-file rebase list:**

- `packages/protocol/src/{versions,messages,skip}.ts`: skip-event, then PRED-P;
- `packages/ui/src/{hud.tsx,layout/phone.tsx}` and `i18n/{en,sk}.ts`: activity-dock and PRED-C (PRED-C rebases; keep the tool in its own component under `ui/src/predators/` so the hud edit is a few lines);
- `packages/sim/src/ants.ts`: PRED-S only (check for an open M3-SPEED lane first);
- `packages/app/src/worker/real-backend.ts`: PRED-C only. PRED-S exports, and never edits app
  files.

---

## 10. Consequences and risks

1. A flag-off run is provably today's run (the hashes are unchanged), so predators cannot break an
   existing gate. The cost is a world flag in three carriers and two compatibility sets.
2. Compatibility now runs in one direction across three version words. A reader accepts older
   files whose bytes are a subset. That keeps players' env saves alive across this bump. It
   extends the ADR-007 addendum's rule ("add a protocol only when its files are byte-compatible"),
   it does not break it.
3. The animal store is the seed of ADR-003's M3 animal store. Prey animals later join with new
   `kind` values and appended columns (section version 2).
4. Risk: forager avoidance may starve trails near a hunter lair (an emergent "trails learn to
   avoid them", spec §7). It is wanted in moderation. The report (§7) watches colony survival
   with the flag on against off.
5. Risk: 64 rows cap later content. Raising it is a layout 7 bump. M3 prey at high counts needs a
   density representation anyway, not rows.
6. The ADR-008 outside hazard and real predators overlap until the designer sets
   `outsideHazardScaleFraction`.

---

## 11. CLAUDE.md row (for the owner of CLAUDE.md)

`| docs/adr/015-predators.md | Predators slice 1: per-run world flag (init, FLG1 v6 byte 41, save @62), animal store (storeId 1, ANIMALS section 14), hunters and bird event, alarm avoid and flee, placePredator intent, snapshot layout 6 animal block, protocol 9; older saves load with predators off |`

---

## 12. Questions for the owner (each has a working default)

| # | Question | Working default |
| --- | --- | --- |
| Q1 | May predators kill a queen walking on the surface (founding)? | **No** in slice 1: workers only. The founding hazard (ADR-006 N3) stays the stand-in |
| Q2 | Do placed predators stay, or leave after a while? | They leave after `placedLifetimeS` (designer). The live cap is `maxPlacedCount` |
| Q3 | Is the place tool available when the switch is off? | **No:** the tool is disabled with a reason. The switch fixes the run's data |
| Q4 | May the player drop a bird? | **Yes:** an immediate event at the point, ignoring daylight, refused while one is active |
| Q5 | Is the tutorial affected? | No: `tutorial-meadow` has no biome, so the switch is hidden and off |
| Q6 | Which predator events stop "skip to next event"? | A bird arriving, and the first predator kill of the run. Not every kill |
| Q7 | Turning predators on in an old or running game | Not possible: the switch is chosen in Choose a world. A later option could rebase the log at the switch tick (ADR-007 §2.4) |
| Q8 | 3D look of predators | Placeholder low-poly shapes now; illustrator art in a later ART lane |
| Q9 | A predators-on garden is harder than today's | Accepted. The designer balances with `outsideHazardScaleFraction` and the densities |
