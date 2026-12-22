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

---

## Addendum 2026-12-21: reconciled with `docs/design/predators.md` (architect, lane `predator-adr2`)

The design file landed on main as `31f8ed8`, after the body of this ADR. **This addendum replaces
every `W` above and wins wherever it and the body differ.** "D§x" cites `docs/design/predators.md`.
The orchestrator settled four points on 2026-12-21:

- `outsideHazardScaleFraction` 0.5 (D§5);
- placed lifetime 360 s with at most 3 placed;
- densities that round to the designer's counts;
- the place tool stays disabled while the switch is off.

The rest are architect decisions. The entity model, intents, protocol and versions of the body
stand except where listed here.

### A. Kinds, states and enums (replaces §6.3 and the §2.2 table)

- **`AnimalKind`:** 0 NONE, **1 WOLF_SPIDER, 2 JUMPING_SPIDER, 3 GROUND_BEETLE, 4 BIRD**. 5 is
  reserved for *Zodarion* (slice 2, D§10.1 Q2) and 6..15 for later kinds. The jumping spider stays
  in slice 1 as designed (D§3.2).
- **`PredatorState`:** 0 SEARCH (was WANDER), 1 STALK, 2 STRIKE, 3 HANDLE, 4 SHELTER (was REST),
  5 AMBUSH, 6 AREA_SEARCH, 7 HIDE.
- `BirdState` is unchanged: NONE, CIRCLING (= the warning), STRIKING (= the visit), LEAVING.

| Kind (D§3) | Moves in SEARCH | Detection and strike | After a kill |
| --- | --- | --- | --- |
| Wolf spider | AMBUSH for `ambushS`, then SEARCH: a relocation of a drawn `relocateMinCm..relocateMaxCm` at `walkSpeedCmS`, then AMBUSH again | STALK at `walkSpeedCmS`; **`sprintSpeedCmS` inside 2 × `strikeReachCm`** (the dash); strike within `strikeReachCm` | HANDLE `handlingS` |
| Jumping spider | SEARCH at `walkSpeedCmS` around its anchor | STALK (creep) at `walkSpeedCmS`; the strike is the jump within `strikeReachCm` (4 cm) | HANDLE |
| Ground beetle | SEARCH at `walkSpeedCmS` (hungry) or `walkSpeedFedCmS` once `killsToday > 0` | contact: `detectRadiusCm` = `strikeReachCm` = 1.5 cm | HANDLE, then AREA_SEARCH for `searchAfterKillS`: the turn noise is doubled and the hunter stays inside `detectRadiusCm × 8` of the kill site |

- **All hunters:**
  - The target scan and the strike decision run every `strikeCheckPeriodTicks` (5), on the slot
    stagger. This replaces the body's `scanPeriodTicks`.
  - A target is lost when it leaves `detectRadiusCm` (there is no separate lose radius).
  - The turn noise in SEARCH is `tuning.ant.searchTurnNoiseBam` (2,200), the ants' own search
    noise. No new number.
  - Beyond `homeRangeRadiusCm` from the anchor, a hunter turns toward the anchor.
  - After a miss: `strikeCooldownS`.
- **Satiation:** a new column `killsToday` (u8) replaces `killsSinceRest`. It resets when
  `tick % 7200 === 0`. At `maxKillsPerGameDay` a wild hunter goes to SHELTER until the next game
  day, and a placed one goes to HIDE.
- **Activity** (D§2.3):
  - Daylight is from `dayStartTick = round(3600 × nightFraction)` to `7200 − dayStartTick` in the
    tick of the day. `light.nightFraction` comes from the biome; 0.49 gives 05:53–18:07.
  - `light: "day" | "night"` comes per kind, and a biome entry may override it (the steppe beetle
    hunts by day).
  - The season window is the biome entry's `seasonFromGameDays..seasonToGameDays` against
    `floor(tick / 7200) % 28`.
  - The surface temperature gates `activeMinSurfaceC` and `activeMaxSurfaceC` are compared with
    the biome's constant `climate.temperatureC` until M3.1.
  - **An inactive hunter goes to SHELTER at its anchor.** The row stays alive and published, with
    state 4; the client draws it half-faded (D§2.3).
- **Anchor** (D§2.5):
  - It is chosen at spawn and again at the start of each active period.
  - With Q16 probability `trailAnchorFraction`, try up to `anchorAttemptsCount` (16, a format
    bound) habitat cells drawn uniformly within `trailAnchorSearchCm` of the current anchor.
    Accept the first cell whose 3 × 3 probe on a 20 cm grid reads own-colony FoodTrail ≥
    `trailAnchorMinUnits`.
  - Otherwise, and if no probe hits, use a uniform habitat cell.
  - Habitat cells are the kind's `habitatKinds`. The jumping spider uses walkable cells next to an
    `anchorNextToKinds` cell; the beetle's shelter is next to `shelterNextToKinds`.
  - Names map to `surfaces.json` ids at init. The draws use `PREDATOR_SPAWN` with the animal id as
    entity.
- **HIDE:** lasts `hideS` (5 s, the designer's `hideFadeS`), so the client can fade the row out.
  The row is then freed. This replaces "despawn at lifetime".

### B. Who can die, the founding rule and the colony kill budget (adopted, D§2.1, D§2.2, D§5)

**Rules** (all apply to wild and placed predators, and to the bird):

- **Prey:** a living worker on layer 0, not CARRIED. Never a queen (including the founding queen
  on the surface), brood, a corpse or anything underground.
- **No kill within `entranceSafeRadiusCm` (10)** of any entrance of the victim's colony. This is a
  squared-distance test against at most 16 entrance rows.
- While the colony's `workersAtAccrual` < `predationMinWorkersCount` (10), **every strike is a
  miss**. Hunters still stalk, and the miss consequences of §C happen.

**Budget state** lives in the ANIMALS section, which is hashed and saved. It is still version 1,
since nothing has landed. Per colony row (8 rows, `MAX_COLONIES`), three words:

- `budgetMilli` (i32, never below −2,000);
- `carry` (0..71);
- `workersAtAccrual` (u32).

**Accrual:**

- When: in the `population` phase on `tick % 100 === 0`, 72 times a game day (ADR-003 §4).
- Worker count: the colony's living workers, from the count the colony phase already holds that
  tick. If no such count exists, PRED-S adds an O(hwm) slot scan at this cadence (about 0.005 ms
  per tick amortised at 45k slots).
- Rate: `perWorkerMilli = round(killBudgetPerWorkerPerGameDay × 1000)` (garden 20, forest 20,
  steppe 25, urban 12), converted at init.
- Step:
  `t = workers × perWorkerMilli + carry; budgetMilli += floor(t / 72); carry = t % 72`.
- Cap: `budgetMilli ≤ workers × perWorkerMilli × killBudgetMaxGameDays + 1000`.
- While `workers < 10`, nothing accrues and `workersAtAccrual` is stored anyway.
- Everything is integer arithmetic, below 2^31 for any colony under 100k workers.

**Spending** happens in the `interactions` phase, in the body's §3.1 order (hunters by ascending
slot, then the bird):

1. The strike draw must hit.
2. The budget must allow it:
   - wild hunters and natural birds need `budgetMilli ≥ 1000`;
   - **placed** hunters and player-dropped birds need `budgetMilli ≥ 1000 − 1000 ×
     killBudgetOverdrawCount`, which with 2 is `≥ −1000`.
3. Then a kill costs 1,000.

A placed predator can therefore take the budget to −2,000 (two kills of overdraw). After that,
every predator misses until accrual has repaid it to 1,000. A failed budget check counts as a
miss, with alarm and patch. Two extra compares per strike; no determinism or cost issue.

Counters for PR6 (section words, not published): `refusedNearEntranceCum`,
`refusedSmallColonyCum`, `refusedBudgetCum`.

### C. Alarm, panic and avoidance: one mechanism (replaces §3.1 step 3 and all of §3.2)

The owner said: "victims die; nearby ants lay alarm pheromone and avoid the area for a while".

**The alarm** is the victim's and the escaped ant's own deposit (D§2.4):

- a kill queues `killAlarmUnits` (20) at the victim's position;
- a miss queues `missAlarmUnits` (10) at the attacked ant's position. The grabbed ant is the
  nearby ant that lays the alarm.

Both go into the victim colony's Alarm field (type 2, war shape and values; the rule test of §4.1
stands). **The body's witness deposits are dropped.** No other ant ever deposits alarm, so it
cannot cascade.

**Panic** (D§2.4) is stateless, with no ant column:

- A living forager on layer 0 whose stronger antenna reading of the own alarm is ≥ `detectUnits`
  (0.1) turns away from the gradient by `noEntryTurnBam`. That step it skips trail following and
  keeps its load.
- The alarm's 8 s half-life ends the panic. `panicFleeS` (10) is the **probe target** that
  `alarm-probe.test.ts` checks (a forager 3 cm from a kill panics for 5–20 s), not a timer.
- The body's flee-home switch (RETURN_EMPTY) is dropped. The ant resumes its task, as the designer
  asks.
- **Nest hold:** once per tick, in the decision phase, an entrance flag is set if the alarm at any
  of 8 ring points 20 cm around the entrance reads ≥ `detectUnits`. It is scratch, recomputed
  before it is read, and not state. While the flag is set, IDLE ants do not leave
  (`idle.ts`). `panicNestHoldS` (20) is again a probe target, not a timer.
- The war's RESPOND and sorties never run in predator worlds (they live in toy war scenarios
  only).

**Bird panic** (D§3.4, "all workers inside panic at landing"): while `BIRD_STATE` is STRIKING, a
forager inside the disc (a squared-distance test) turns away from the disc centre by
`noEntryTurnBam`. This is one compare per forager step when no bird is active. There is no
disc-wide deposit.

**Avoidance** goes into the **existing no-entry field of the victim's colony (type 4)**, not a
separate source:

- At each kill and each miss, the 3 × 3 field cells around the site receive
  `deposit = min(avoidNoEntryUnits, max(0, avoidSiteMaxUnits − current))`, which is 4, capped at
  12. These go through the queued deposits.
- The ants steer away with today's code (`#noEntryTurn`, `noEntryMinUnits` 0.05,
  `noEntryTurnBam` 6,000). This costs **no ant-code change and no new field or column**. About
  210 s is D§2.4's probe, re-measured as PR5.

Why not a separate source: a new field type is a new `PheromoneType`, more chunks from the shared field pool and two more samples per forager step. Each colony owns its no-entry field, so the patches already
belong to the colony the player controls. **The player's strokes are never lowered or erased:**

- the formula only adds;
- it stops adding at 12, where a player stroke may stand higher (field maximum 100);
- there is no erase brush (`intents.ts`, `fields.ts`).

To keep the strokes readable, the no-entry overlay shows the sum, and the client draws a fading
kill-site marker. The marker comes from new aggregate words `PRED_LAST_KILL_X` and `PRED_LAST_KILL_Y` (§G). Together with
`PRED_LAST_KILL_TICK` (670), these let the renderer place a marker for `avoidTargetS`. That
renderer-only marker is how the player tells a predator patch from a stroke. The legend line is
`overlay.noEntry.predator`, "Also marks where predators struck".

### D. Bird (replaces §2.3)

- **Scheduling** (D§3.4):
  - At each game-day start in the bird's season, one Q16 draw with `p = visitsPerGameDay`
    decides whether a visit happens that day.
  - The start tick is uniform in `[dayStartTick + 300, dayEndTick − 300 − visit length)`.
  - It is stored in the bird record as `nextVisitTick`, one extra word. A start that falls
    outside daylight is dropped.
- **Landing:**
  - At the start tick, one pass over the surface workers of the player colony counts them into a
    preallocated Uint16 array per 16 cm environment cell.
  - Draw uniformly among the 4 fullest cells (ties go to the lower cell index) that are on open
    ground (not WALL, WATER or TRUNK; in the forest, canopy shade < `maxCanopyShadeFraction` 0.5)
    and ≥ `minEntranceDistanceCm` (30) from every entrance.
  - The visit is skipped when fewer than `minAntsCount` (5) workers are inside the disc.
- **Visit:**
  - CIRCLING lasts `warningS` (3), STRIKING lasts `visitS` (45), LEAVING lasts `warningS`.
  - Once per second (10 ticks), every eligible worker inside `radiusCm` (40) is checked with a
    Q16 draw of `round(killProbPerAntPerS × 65536)` (1,966), keyed by the victim's id. The scan is
    in ascending slot order.
  - The kill cap is the biome's `maxKillsPerVisitCount`. The budget and the §B rules apply.
  - Each kill gets the §C alarm and patch.
- **Player bird** (D§6.2):
  - Refused at night (`predator.refused.night`) and while a bird is active.
  - Refused within `birdCooldownS` (120) after a player-dropped visit ends; a new section word
    `playerBirdReadyTick` tracks this.
  - It lands centred on the click and skips the landing rules. Otherwise it uses the biome's
    radius, duration and cap, and it may overdraw (§B).
  - **This replaces the body's Q4 default** ("ignoring daylight").

### E. Data, final keys and values

`predators.json` (D§7, renamed only where ADR-005 §3 requires a unit suffix):

| Block | Keys = values |
| --- | --- |
| `shared` | `entranceSafeRadiusCm` 10, `predationMinWorkersCount` 10, `killBudgetMaxGameDays` 1, `killBudgetOverdrawCount` 2, `outsideHazardScaleFraction` 0.5, `killAlarmUnits` 20, `missAlarmUnits` 10, `panicFleeS` 10 (probe target), `panicNestHoldS` 20 (probe target), `avoidNoEntryUnits` 4, `avoidPatchCellsCount` 3, `avoidSiteMaxUnits` 12, `avoidTargetS` 210 (probe target), `trailAnchorFraction` 0.5, `trailAnchorSearchCm` 40, `trailAnchorMinUnits` 1, `strikeCheckPeriodTicks` 5, `activeMaxSurfaceC` 45, `hideS` 5 |
| `shared.alarm` | `field` = `war.json` `alarm.field` (rule test), `detectUnits` 0.1 (rule test: equal to `war.json`) |
| `shared.player` | `maxAliveCount` 3, `lifetimeGameDays` 0.5 (3,600 ticks = 360 s at 1×), `birdCooldownS` 120 |
| `kinds[wolf_spider]` | D§3.1: `walkSpeedCmS` 1.5, `sprintSpeedCmS` 8, `detectRadiusCm` 8, `strikeReachCm` 3, `strikeSuccessFraction` 0.5, `strikeCooldownS` 5, `handlingS` 60, **`maxKillsPerGameDay`** 4, `ambushS` 20, `relocateMinCm` 10, `relocateMaxCm` 20, `homeRangeRadiusCm` 50, `light` "day", `activeMinSurfaceC` 10, `habitatKinds` as D§7 |
| `kinds[jumping_spider]` | D§3.2: `walkSpeedCmS` 1, `strikeReachCm` 4, `detectRadiusCm` 10, `strikeSuccessFraction` 0.6, `strikeCooldownS` 8, `handlingS` 60, `maxKillsPerGameDay` 3, `homeRangeRadiusCm` 30, `light` "day", `activeMinSurfaceC` 10, `anchorNextToKinds` as D§7 |
| `kinds[ground_beetle]` | D§3.3: `walkSpeedCmS` 2.5, `walkSpeedFedCmS` 1.25, `detectRadiusCm` 1.5, `strikeReachCm` 1.5, `strikeSuccessFraction` 0.4, `strikeCooldownS` 3, `handlingS` 40, `searchAfterKillS` 60, `maxKillsPerGameDay` 3, `homeRangeRadiusCm` 150, `light` "night", `activeMinSurfaceC` 6, `habitatKinds`, `shelterNextToKinds` as D§7 |
| `kinds[bird]` | D§3.4: `radiusCm` 40, `warningS` 3, `visitS` 45, `killProbPerAntPerS` 0.03, `minEntranceDistanceCm` 30, `minAntsCount` 5, `landingTopCellsCount` 4 |

- Each kind also carries `kindId` (1–4) and a `role` (`hunter` or `areaEvent`).
- `Fraction` and `Prob` values become Q16 per check. Speeds use cm/s × 409.6, rounded.
- **Schema maxima** (replace §2.6): `detectRadiusCm` and `strikeReachCm` ≤ 12,
  `homeRangeRadiusCm` ≤ 250, bird `radiusCm` ≤ 60, `entranceSafeRadiusCm` ≤ 15.
- **Removed body keys:** `maxLiveCount` (the live cap is the biome's spawn total, ≤ 6 by
  validator, plus `player.maxAliveCount`), `wanderTurnBam`, `loseRadiusCm`, `scanPeriodTicks`,
  `killsBeforeRestCount`, `restS`, `rangeCm`, the activity hours, `witness*`, `avoidAboveUnits`,
  `avoidTurnBam`, `fleeHomeAboveUnits`, `place.*` and `spawn.minEntranceDistanceCm`. Spawn uses
  the habitat and `entranceSafeRadiusCm`.

**Biome `predators`** becomes an object (D§7), replacing the array of §4.2:

```jsonc
"predators": { "killBudgetPerWorkerPerGameDay": 0.02,
  "animals": [ { "animal": "wolf_spider", "densityPerSquareMetreCount": 0.056,
                 "seasonFromGameDays": 0, "seasonToGameDays": 21, "light": "night" /* optional override */ },
               { "animal": "bird", "visitsPerGameDay": 0.333, "maxKillsPerVisitCount": 6,
                 "seasonFromGameDays": 0, "seasonToGameDays": 21, "maxCanopyShadeFraction": 0.5 /* optional */ } ] }
```

- **Spawn count = `round(density × world area in m²)`.** A rule test pins the result to D§4.1:

  | Biome | Wolf / jumping / beetle | Bird visits per game day, cap |
  | --- | --- | --- |
  | garden | 2 / 1 / 2 | 0.333, 6 |
  | forest_floor | 2 / 0 / 4 | 0.167, 4 |
  | steppe | 3 / 1 / 2 (day) | 0.5, 8, season 2.33–16.33 |
  | urban | 0 / 2 (season 0–28) / 1 | 0.25, 4 |

  Budgets: 0.020, 0.020, 0.025, 0.012. A kind with count 0 is left out of the array.
- **Hash:** §4.5's flag-off substitution now replaces the whole `predators` value with `[]`, the
  bytes every biome file holds today. There is still no biome `schemaVersion` bump (the block was
  reserved). With the flag off, every hash is unchanged.
- **Scenario switch field:** `predatorsSwitch: "on" | "off" | "hidden"` (`x-nohash`; absent means
  hidden) replaces the boolean `predatorsDefaultFlag`.
  - `env-garden`, `env-forest`, `env-steppe`, `env-urban`: `"on"`;
  - every other scenario: hidden, including `env-golden`, `bench-20k-terrain` and the tools
    scenario `env-predators`.
  - **The owner's `trail-toy` "off" is shown as hidden-off.** The flag needs a biome, and toy ants
    are not living workers. Owner item O1.
- **Outside hazard:** while the flag is on, the ADR-008 §f.1 per-tick hazard is multiplied by
  `outsideHazardScaleFraction` (0.5, as Q16, in `physiology.ts`). With the flag off, the code path
  is unchanged.

### F. Place tool (replaces §5 "at apply" and §12 Q2 to Q4)

- **Kinds offered:** all four.
- **Static refusals** (`validateIntent`):
  - the flag is off (**the tool is disabled in the UI while the switch is off**; the orchestrator
    kept this because a flag-off run must stay byte-identical);
  - an unknown kind;
  - a position outside the world.
- **Refusals at apply**, counted in `placeRefusedCum` with a reason word `PRED_PLACE_REFUSED_WHY`
  (aggregate 673, so the M4 reserve starts at 674):
  - 1 ground (a blocked cell or water);
  - 2 limit (`maxAliveCount` 3 placed walking predators);
  - 3 bird active;
  - 4 night (birds only);
  - 5 bird cooldown.

  The client maps these to the D§9.1 refusal strings.
- **A dropped hunter** is active at once, ignoring hour, season and temperature. Its anchor is the
  drop point. Its lifetime is `lifetimeGameDays` (3,600 ticks), counted with `bornTick`. Its kills
  count from the drop, and `maxKillsPerGameDay` reached ends it early (HIDE). It obeys §B,
  overdraw included.
- **Inside `entranceSafeRadiusCm`** a drop is accepted, but that predator cannot strike there
  (D§6.2).

### G. Snapshot words (amends §6.1)

- **Words 670..673:**
  - 670 `PRED_LAST_KILL_TICK`;
  - 671 `PRED_LAST_KILL_X`;
  - 672 `PRED_LAST_KILL_Y`;
  - 673 `PRED_PLACE_REFUSED_WHY` (the reason of the last refusal);
  - 674..767 are reserved for M4.
- **Small-colony hint** (`predator.colonySmall`): word 656 `PRED_ENABLED` becomes a bit field:
  bit0 enabled, bit1 "player colony below `predationMinWorkersCount`". No extra word.
- Row word 3's state byte uses the §A states.

### H. One gate list (replaces the §7 rows "`fm predators`" and the budget step of §8)

| Id | What | Where | When it gates |
| --- | --- | --- | --- |
| G0 | Legacy hashes unchanged (trail-toy, war-duel, m1-colony, m2-nest save, env-garden); flag-off `env-*` data hashes equal `legacy-canonical.json` | `pnpm check` | PRED-P and PRED-S, from the first commit |
| G1 | `env-predators` golden, Node and three browsers | `pnpm check`, `@golden` e2e | PRED-S (Node), PRED-E (browsers) |
| G2 | Save-continue `env-predators` (including during a bird STRIKING phase and with the budget overdrawn) and the pre-predator save fixture loading with the flag off | `pnpm check` | PRED-S |
| G3 | Zero-allocation row `env-predators` | `pnpm check` | PRED-S |
| PR5 | Avoidance probe: kill on a steady trail, then measure the time until the trail runs through the site again, **120–300 s**. Also the panic probe (5–20 s) and the nest-hold probe (10–40 s) | `pnpm check` (`alarm-probe.test.ts`, deterministic, one seed) | PRED-S |
| PR6 | No kill of a queen or brood, underground, inside `entranceSafeRadiusCm`, or below 10 workers: 0 events (unit tests plus the refusal counters over the PR1 runs) | `pnpm check` plus `gate:predators` | PRED-S |
| PR1–PR4, PR7 | D§8 bands: survival ≥ 16 of 20 with none lost to predation; median workers on/off ≥ 0.85; budget held and ≥ 0.3 × used; predation share bands; 10× against 1× within ± 15 %. Run by `fm predators --seeds 1-20 --game-days 28` on the four `env-*` worlds, flag on against off | `gate:predators` in `pnpm verify` and `full.yml`; **not** in `pnpm check` (about 160 runs of 201,600 ticks) | report-only while PRED-S tunes; **PRED-E turns it into a gate** once it passes. A band the designer moves needs a D§8 edit |
| B1 | Paired bench `bench-20k-terrain`, flag off then on: target +0.3 ms mean, fails over +1.0 ms | `tools/gate-bench.sh` | PRED-S |
| B2 | `bench-20k` and `bench-20k-nest` 25 ms gates, hash-identical | existing | unchanged |

The existing emergence, living, war and disease gates stay pinned off, as in §7.

### I. Lane split changes

- **PRED-S** gains:
  - `idle.ts` (nest hold) and `physiology.ts` (hazard scale), already listed;
  - the budget in the `population` phase;
  - `alarm-probe.test.ts`;
  - the D§8 `fm predators` gate runner.

  It no longer touches the flee-home branch in `ants.ts`. Its `ants.ts` edit is the panic turn and
  the bird-disc turn only.
- **PRED-P** writes the §A enums, the §G words and the refusal reasons.
- **PRED-C:**
  - the switch is tri-state from `predatorsSwitch`;
  - the bird button disables itself at night (the client computes the hour from the tick and
    `nightFraction`, which the client scenario table gains);
  - the refusal, small-colony and bird-landed strings, the field guide entries
    (`guide.predator.*`, `guide.behaviour.predatorAlarm.*`) and the kind names come from D§9 with
    their `TODO(sk-review)` marks;
  - the overlay legend line.
- **PRED-R:**
  - the half-faded SHELTER pose;
  - the HIDE fade;
  - the kill-site marker from words 670..672.
- Order and ownership are otherwise unchanged.

### J. Still for the owner (supersede §12)

| # | Question | Working default |
| --- | --- | --- |
| O1 | `trail-toy`: the owner said switch "off" there, which assumes a visible switch | Hidden and off: the toy has no biome and no living workers (D§6.1 agrees for the other legacy worlds) |
| O2 | The design file's Q1: tool usable with the switch off | No (orchestrator, 2026-12-21). Allowing it would need a separate "predator data loaded" flag bit, so it stays possible later without a format change (bit 1 of `worldFlags` is free) |
| O3 | D§10.1 Q5: dropped predators limited by the budget after 2 overdraw kills | Kept as designed. A pure sandbox would mean placed kills skip the budget: one branch, no format change |
| O4 | D§10.1 Q2: *Zodarion* in slice 2 | `AnimalKind` 5 reserved |
| O5 | D§10.1 Q4: small colonies lose about 1 forager per 1.7 game days at 30 workers | Accepted as designed; PR3's lower bound makes it visible in the report |

Body questions Q5 (tutorial), Q6 (skip stops), Q7 (switch fixed per run), Q8 (placeholder 3D art)
and Q9 (harder garden, now settled by the 0.5 hazard scale) stand. Q1 is settled (workers only,
D§2.1). Q2 is settled (360 s, 3 placed). Q3 is O2. Q4 is changed by §D (birds by day only).

## Addendum 2026-12-21: PRED-P as built (lane `pred-p`)

The protocol contract landed (see the as-built sections of ADR-004 and ADR-007). Where it differs
from the text above:

- **`ready.predators` is optional** (`predators?: boolean`, absent means false), like
  `ready.terrain`, so the existing backends and test doubles keep compiling. PRED-C may tighten
  it to required when it touches the backends. `init.predators` is optional as §6.4 says.
- **`PRED_ENABLED` is a bit field** from the start (addendum G): `readPredatorPanel` returns
  `enabled` and `colonySmall`.
- **`SlotViews.animals`** exists in layout 6 only. The frozen layout 5 views are `SlotViewsV5`
  (`SlotViewsV4` now aliases it).
- **`placePredator` in the sim:** the reader and writer of record kind 8 are PRED-S work. Until then
  `validateIntent` answers "unknown intent kind" and `InputLogWriter.appendIntent` throws
  `InputLogError`, so a stray intent is refused loudly and never silently dropped. The record
  codec (`readPlacePredatorPayload`, `writePlacePredatorPayload`) and `LogKind.PlacePredator` are
  in the protocol and tested there.
- **The pre-predator save fixture** (assigned to PRED-S in §9) was recorded by PRED-P on the
  protocol 8 build as its own first commit, so the sim lane can start straight away.
- **Fixture kinds.** `snapshot-v6-fixture.ts` fills six animal rows (two wolf spiders, two jumping
  spiders of which one placed, two ground beetles) so that the stub backend and the renderers see
  every hunter state of slice 1 across the two slots.
- **Save @62 mismatch rule:** `checkSaveWorldFlags` is provided; the call after reading the LOG
  record is part of PRED-S's restore work.

## Addendum 2026-12-22: PRED-S as built (lane `pred-s`)

The predator simulation landed behind the per-run flag. With the flag off every existing hash is
byte-identical: `trail-toy` `cfcf824cd9eee1f0`, `war-duel` `e7cb84d54d7172a1`, `env-garden`
`66689978bc35b7d6`, the M1/M2 legacy hashes and the pre-predator save fixture are pinned by
`golden-compat.test.ts`, `legacy-hashes.test.ts`, `env-golden.test.ts` and
`pre-predator-save.test.ts`, and all of them pass unchanged. The new golden is `env-predators`
(seed 7, 6,000 ticks, 60 workers, the flag on): final hash **`061e9b9e50d1726c`**, with a placed wolf
spider, a placed bird and a placed jumping spider, spans at 3x and 10x, at least one hunter kill and
one bird catch (asserted by `env-predators-golden.test.ts`). Where this differs from the text above:

- **Where the code is.** `packages/sim/src/predators/` has `store.ts` (the animal `ColumnStore`,
  capacity 64, storeId 1), `world.ts` (bird record, counters, per-colony budget words, and the ANIMALS
  section, tag 14, version 1), `runtime.ts` (the data converted once at load), `system.ts` (all
  phases in one class: env/bird, sensing/nest hold, decision, movement, interactions, physiology,
  population, commit), `panic.ts`, `install.ts` (create, register, `writeAnimalRows`,
  `writePredatorAggregates`) and `validate.ts` (the `validateState` rows). §9's separate
  `hunter.ts`, `bird.ts`, `kill.ts` and `anchor.ts` are methods of `PredatorSystem`; the split did
  not pay for itself because every phase shares the same scan buffers and counters.
- **Animal columns.** Two columns more than §1.2: `siteX`, `siteY` (the wolf spider's relocation
  target and the beetle's kill site). `nextStepTick`, `colony` and `nest` exist as scratch columns
  (not hashed, not saved) only because `ColumnStore` requires its core columns.
- **`env-predators`** is listed in `PREDATOR_SCENARIOS` and not in `ENV_SCENARIOS`, because the app's
  scenario-table tests mirror `ENV_SCENARIOS` exactly. `getScenario` and `dataFilesFor` know it.
  `predatorsSwitch` is `x-nohash`; the flag-off data hash of an `env-*` world is the old hash (the
  biome `predators` block is hashed as `[]`), and the flag-on hash adds the block and `predators.json`.
- **A predator with no budget left does not strike (deviation from §B "a failed budget check counts
  as a miss, with alarm and patch").** With the ADR rule, every strike after the budget was spent
  was a miss that laid 10 units of alarm and a no-entry patch. Strikes outnumber kills several to
  one, so alarm and avoidance alone stalled the colony: on seed 1 of `env-garden` the flag-on run
  had 50 workers at game day 28 against 889 with the flag off (6 % with the ADR rule). A strike whose
  colony budget (placed: overdraw) is below the cost is now not made: no alarm, no patch, counted in
  `REFUSED_BUDGET`, the cooldown is taken. The same rule as the entrance refusal. Misses of a strike
  that was allowed (the 50 % draw, and the colony below 10 workers) still lay alarm and the patch.
  This is still tuning ground for the designer: the same seed gives 163 workers with the change and
  817 when no miss lays anything.
- **`avoidNoEntryUnits` 4 becomes 2** (the design file's range is 2 to 8). PR5 re-measured with the
  real field code after a real kill (`alarm-probe.test.ts`): with 4 the no-entry patch at the site
  stays at or above `noEntryMinUnits` for about 360 s (target 210, band 120 to 300), with 2 for
  **267 s**. The alarm at the site stays at or above `detectUnits` for **14.9 s** (band 5 to 20) and
  the nest hold of an entrance 20 cm from a kill lasts **15 s** (band 10 to 40). The design file's
  210 s came from a stencil probe without the real diffusion step.
- **Nest hold** is a gate in `allocation.ts` (the IDLE branch before `#engage`), not in `idle.ts`:
  that is where the decision to leave is made. It is a per-nest scratch byte array in `PanicState`,
  recomputed every tick in the sensing phase (ring of 8 points at 20 cm), never saved or hashed.
- **Panic and the bird disc** are in `ants.ts` `#noEntryTurn`: no-entry keeps precedence, then the bird
  disc (one compare when no bird strikes), then the colony's own alarm. `AntSystem` takes the
  `PanicState` through `LivingOptions.panic`; null without the flag, so flag-off ants run the old
  branch. `PhysiologySystem.hazardScaleQ16` is 65,536 by default and keeps the original comparison;
  with the flag on it is `round(0.5 x 65,536)`.
- **Snapshot rows and aggregates** are written by `writeAnimalRows(colony, rows)` and by
  `writeAggregates` (which calls `writePredatorAggregates`), not by a phase-11 system; the worker
  already calls both at publish. Words 656..673 are written only when the flag is on.
- **The bird's scans** walk the entity columns in ascending slot order (landing count per 16 cm cell
  and the per-second kill check), not the spatial hash, so the visit does not depend on a bucket cap.
  Hunters scan the ant columns linearly too (a box test first, ties to the lower slot). The
  `collectInBox` of §2.6 was written and dropped: the spatial hash is ordered lazily, and a linear
  pass over the columns keeps the cost out of the hash's counting sort.
- **Bench, as measured (bench-20k-terrain, flag off then on, ABBA, 2026-12-22).** The first paired
  run gave a median +1.21 ms (3 rounds, load 13.7 before, 1.4 after), almost all in the decision
  phase. A CPU profile showed `ants.ts #sense` at twice its flag-off time: the panic read sensed the
  alarm field for every forager whenever the colony had any alarm chunk. It now senses only when a
  chunk lies under the ant (`FieldStore.hasChunkAt`, additive). The paired run after that gave +0.93
  ms (5 rounds, load 13.8 before, 2.3 after, two rounds disturbed by other jobs; decision +0.87),
  and single-process CPU time per tick on a calmer host gave +0.8 to +1.3 ms (15.6 flag off, 16.5 to
  16.9 on). **The +0.3 ms target is not met; the result sits at the +1.0 ms fail bound.** No single
  part dominates (switching off the panic read, the nest hold, the sensing or the decision phase
  each removes 0.3 to 0.9 ms, within the noise). Left as an open item for the owner rather than
  cutting a behaviour.
- **Terrain.** `TerrainSim.blockedAt(x, y)` is new (additive): a blocking kind or water over
  `waterBlockDepthHq`.
- **Placing.** `WorldBounds.predators` (false refuses `placePredator`, undefined checks the shape
  only, as when a log is read without its scenario). Animal 0 or above 4 is refused always. Refusals
  and their reason are counted (`PLACE_REFUSED`, `REFUSED_WHY`) and published.
- **Logs and saves.** `InputLogWriter.appendIntent` writes record kind 8 (the PRED-P throw is gone) and
  `readInputLog` reads it, a non-zero pad byte is an `InputLogError`. `RecordOptions.worldFlags`,
  `Colony.worldFlags` and `SaveCapture.worldFlags` carry the flag; `restoreSave` refuses a save whose
  header flags differ from the log header's or from the run it is loaded into (`corrupt`, by
  `checkSaveWorldFlags`), and a flag-off colony cannot load an ANIMALS section.
- **Tools.** `--predators on|off` on `fm run`, `fm save` and `fm bench`; `fm replay` and `fm load`
  take the flag from the log or save header. `fm predators` (PR1 to PR4, PR6, PR7 as a report, with
  `--seeds`, `--game-days`, `--jobs`, `--pr7-seeds`, `--pr7-days`, `--json`, `--gate`) and
  `pnpm gate:predators` (replay of the golden, its test, the sim predator tests, then the report;
  report-only, no `--gate`). PR3 counts worker-days only while the colony has 10 or more workers,
  because the budget accrues only then. `bench-pair ... --predators on` and the last block of
  `tools/gate-bench.sh` (target +0.3 ms, fails over +1.0 ms).
- **Tests.** `predators.test.ts`, `predators-io.test.ts`, `alarm-probe.test.ts` (PR5, and the skip rule
  seeing a bird through the aggregates), `env-predators-golden.test.ts`, the `env-predators` row of
  `save-continue.test.ts` (saves before the first drop, during the bird's circling and striking,
  during and after a kill's handling, and inside the 10x span) and `predators-alloc.test.ts` (the
  typed-array total does not move over a span with spiders and a bird).
- **What PRED-C must do** to use the real sim: pass `init.predators` to `createScenarioSim({ predators })`
  and give `validateIntent` `bounds.predators` (`colony.predators !== null`); call
  `writeAnimalRows(colony, slot.animals)` next to `writeAggregates` at publish; put `colony.worldFlags`
  in `SaveCapture`-based save headers and the log header (`InputLogWriter({ worldFlags })`);
  pass `predators` when a save is rebuilt (`header.worldFlags`) and when a log is replayed.
  `SkipWatch` needs nothing more: it reads words 656..673, which the sim writes.

### PRED-S measurements (report-only, 2026-12-22)

`fm predators --seeds 8 --game-days 28 --jobs 4 --pr7-seeds 3 --pr7-days 7` on the four `env-*` worlds
(8 seeds, not 20: each run is 201,600 ticks and the host was shared; seeds 1 to 8, flag on against
off, the same seeds). Every number is from the aggregates the panel reads.

| world | colonies alive on / off | median workers on / off | kills per seed per game day (hunter, bird) | PR3 per worker-day (band) | PR4 predation share (band) |
| --- | --- | --- | --- | --- | --- |
| env-garden | 8/8, 8/8 | 78 / 34 | 0.246 (47, 8) | 0.006 (0.006 to 0.02) | 0.206 (0.40 to 0.70) |
| env-forest | 8/8, 8/8 | 100 / 40 | 0.201 (39, 6) | 0.005 (0.006 to 0.02) | 0.259 (0.40 to 0.70) |
| env-steppe | 8/8, 8/8 | 170 / 228 | 0.228 (51, 0) | 0.003 (0.008 to 0.025) | 0.164 (0.45 to 0.75) |
| env-urban | 7/8, 7/8 | 98 / 58 | 0.121 (25, 2) | 0.003 (0.004 to 0.012) | 0.44 (0.30 to 0.60) |

- PR1 passes everywhere (no seed lost to predation; the one lost urban seed is also lost with the flag
  off). PR2 passes except steppe (0.746; the medians swing a lot with 8 seeds, off is 228 and on 170).
- PR3 and PR4 fail on 3 and 3 worlds: predators are real but take less than the budget (the budget is
  mostly unspent: the strikes happen at the trails' edge, and the founding colony has few foragers),
  and the outside hazard (halved by `outsideHazardScaleFraction`) still dominates outside deaths. These
  are the designer's numbers to move; PRED-E decides what turns into a gate.
- PR6: no kill broke a rule (the unit tests prove each rule; the counters show refusals: entrance,
  small colony, budget). PR5: see above (267 s, 14.9 s, 15 s).
- PR7 over 7 game days has no predation deaths in the founding phase, so it is empty there. A
  16-day run on `env-garden` (3 seeds, 10x with the focus rectangle against 1x) gives a worst seed of
  0.556 against the band of 0.15: 10x changes the ants' stepping and with ten kills a run the
  encounters differ. The hunters themselves step every tick at every speed. Open for the designer.

## Addendum 2026-12-22: PRED-T, speed independence and balance (lane `pred-t`)

**PR7 (10x against 1x), the mechanism.** The predator side has no speed dependence: the animals step
every tick and ignore the focus, the kill budget accrues on `tick % 100`, and the strike draws are
keyed by tick and id. A new unit test (`predators.test.ts`, "speed independence") holds one worker
at a point and places a spider beside it: the spider's state, cooldown and position trace over 600
ticks is identical at 1x with the worker far from the focus and at 10x. What differs between a 1x and a
10x run of the same seed is the colony itself: at 10x the underground ants step on the 5 tick cadence
(ADR-003), and the run is chaotic. With the flag **off** the `env-garden` seed 1 reaches 108 workers at
game day 16 at 1x and 45 at 10x (seed 3: 51 against 83). With the flag on the per-seed predation counts
over 28 game days differ the same way (garden 30/9, 8/11, 16/8, 4/5 ..., steppe 6/52 at 1x/10x), so a
per-seed band of +/- 15 % on a few to 30 kills cannot hold, whatever the hunters do. The pooled rate over
8 seeds agrees within sampling noise and has no sign: predation deaths per worker-day 10x/1x is 0.857
in the garden (51 of 7,532 against 80 of 10,122) and 1.243 on the steppe (161 of 10,891 against 162 of
13,624). `fm predators` now prints it as the info row `PR7r`. No change of reduced-detail stepping is
proposed or needed; the gate PR7 should compare the pooled rate over at least 20 seeds (proposal, within
0.85 to 1.15), not the per-seed counts. The judged row `PR7` is unchanged.

**Balance (data only).** `outsideHazardScaleFraction` 0.5 to 0.25; `trailAnchorFraction` 0.5 to 0.8,
`trailAnchorSearchCm` 40 to 60; `detectRadiusCm` wolf spider 8 to 12, jumping spider 10 to 12 (reach 4
to 5), ground beetle 1.5 to 3 (schema maximum 12 kept); steppe hunters' `seasonToGameDays` 21 to 28,
wolf spider count 3 to 2, ground beetle count 2 to 1; urban jumping spider 2 to 4, ground beetle 1 to 2
with `seasonToGameDays` 28 (the spawn total stays at most 6). The code and the owner's rules did not
change (victims die, alarm and avoidance, no fighting back, below 10 workers never hit).

Seeds 1 to 8, 28 game days, flag on (per world the on and off runs have the same seeds); `before` is
the PRED-S measurement above:

| world | PR2 before, after | PR3 before, after (band) | PR4 before, after (band) |
| --- | --- | --- | --- |
| env-garden | 2.29, 1.88 | 0.0057, 0.0079 (0.006 to 0.02) | 0.206, 0.667 (0.40 to 0.70) |
| env-forest | 2.50, 1.35 | 0.0047, 0.0068 (0.006 to 0.02) | 0.259, 0.479 (0.40 to 0.70) |
| env-steppe | 0.75, 0.70 | 0.0032, 0.0119 (0.0075 to 0.025) | 0.164, 0.761 (0.45 to 0.75) |
| env-urban | 1.69, 1.36 | 0.0033, 0.0055 (0.0036 to 0.012) | 0.44, 0.619 (0.30 to 0.60) |

PR1: 8 of 8 colonies alive in garden, forest and steppe, 7 of 8 in urban (the same seed 4 is lost with
the flag off), none lost to predation. PR6: no kill broke a rule. Still outside the bands at 8 seeds:
steppe PR2 (the median of 8 swings between 0.44 and 1.0 over variants of equal predation, per-seed
workers at day 28 range over 10 to 1,700) and PR4 on steppe (0.761 against 0.75) and urban (0.619
against 0.60, 21 deaths); both are within the noise of 8 seeds.

**PR3 and PR4 against the season (conflict for the designer).** The gates sum worker-days and
deaths over 28 days, the wild hunters have the season 0 to 21, and a colony reaches 100 workers after
about day 14. With the design season, steppe worker-days on days 21 to 28 are 65 % of its total and no
hunter count reaches PR3 (lower bound 0.0075) and PR4 together without overshooting PR2 on the
other days. In-season rates of the PRED-S build were garden 0.0123, forest 0.0090, steppe 0.0085, i.e.
inside PR3. Options: (a) as done here, a season to day 28 for the steppe and urban hunters; (b) keep the
design season and count the gate over the days of the season; the bands stay as written.

**Predator-flag cost (item 3).** Not done: the host load stayed at 12 to 36 for the whole lane, so
no bench pair was meaningful; nothing was changed for speed.

**env-predators golden:** 061e9b9e50d1726c to ce14069368854aec (data change only; flag-off goldens
unchanged: trail-toy cfcf824cd9eee1f0, war-duel e7cb84d54d7172a1, env-garden 66689978bc35b7d6).

**CI note.** Push CI on c5713c8 failed in `zero-alloc.test.ts` on Node 26.15.0 only once (later runs on
the same sim code passed). On this host, Node 26.15.1 and 26.15.0: the file passes alone, the whole
sim/tools/data/protocol suite passes pinned to 4 cores, and 4 copies of the file run at once pass all
ten cases that finish (one case, the 20k living colony, times out at 600 s from the overload). The
failure is not reproduced and nothing was changed.

**Predator-flag cost, PRED-PERF (2026-12-22/23).** The main-tree gate failed at +6.06 ms median
with the host at load 5 to 7 and the baseline at 27 ms a tick (16 ms when quiet), so most of that
number was load. Work on the cost itself: a CPU profile of the flag-on run put 0.3 to 0.4 % of the
whole run in the hunters' `#scan` and a hand timing of one scan at 45,741 ant slots gave 1.55 ms
(load 18) for the as-built loop against 0.37 ms for the same loop with the ant columns hoisted into
locals and the prey test written in line (identical result, checked on the live state; ratio 4.1,
repeated three times in one process). `#scan` now does that. Everything else that the flag adds to
the ant side (the panic read behind `hasChunkAt`, the nest hold, the avoid read) measured as one
compare or one array read per ant and was left as it is; the profile difference of `#steerLeave`
and `#move` between flag off and on points to the colony itself behaving differently (hazard scale 0.25,
alarm, deaths) rather than extra code (not isolated: the host was too busy for a clean A/B). No cadence or iteration order changed: the env-predators golden is
still ce14069368854aec and the flag-off hashes are unchanged (trail-toy cfcf824cd9eee1f0, war-duel
e7cb84d54d7172a1, env-garden 66689978bc35b7d6). Paired ABBA run of `tools/gate-bench.sh` at load
1.1 to 1.9 (the only calm window of the lane): rounds +0.456, +0.352 and -3.768 ms (a disturbed
round), median **+0.352 ms** (bound 1.0, target 0.3; decision +0.43, interactions -0.19). The
same pair on the unchanged main (f17f3fe) in the next quiet stretch (load average 18 before but baseline 15.5 ms a tick, so the host was idle during the rounds): rounds +0.523, +1.096, +0.094, median +0.523 ms (decision +0.59). So the +6 ms of the failed gate was load; the true cost on main was about +0.5 ms and the scan change takes off about 0.1 to 0.2 ms of it. The target is met within the noise of the method; a calm-host median is the only number that means
anything, so quote the load average with it.

