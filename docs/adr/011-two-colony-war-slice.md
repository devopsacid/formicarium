# ADR-011: Two-colony war slice (M4 preview)

- Status: Proposed (2026-11-30, lane WAR-A)
- Date: 2026-11-30
- Numbering: the brief asked for `010-…`, but ADR-009 (header and §7.3) reserves **ADR-010** for
  aggregate populations inside a player colony. This ADR therefore takes 011, and 010 stays
  reserved as ADR-009 says.
- Governs: the war slice lanes WAR-S (sim, data, tools) and WAR-C (protocol, render, ui, app,
  e2e). Content comes from WAR-D, which writes `docs/design/war-numbers.md` in parallel.
- Owner request (2026-11-30): "prepare 2 ant colonies simulations... with attacking scenario to
  each other".
- Sources:
  - `docs/spec.md` §8 (escalation ladder, combat resolution, home ground) and §13 (tick order,
    spatial hash, combat via engagement lists, AI colonies use the same brushes, budgets).
  - `docs/implementation-plan.md` M4 (M4.1 identity, M4.2 combat, M4.4 AI, M4.8 harness, M4.9 UI)
    and Status (M1 exit gate open).
  - ADR-001…009 with their addenda.
  - Code as of main `21b55e3`:
    - `packages/sim/src/{sim,store,ants,tasks,fields,scenario,spatial-hash,scheduler,physiology,death,world,aggregates,rng,validate-intent}.ts`;
    - `packages/sim/src/runtime/tuning.ts`;
    - `packages/data/src/{index,canonical,scenarios.json,tuning.json,species/lasius_niger.json}`;
    - `packages/protocol/src/{versions,snapshot-layout,intents,visual,messages,aggregates-v2}.ts`;
    - `packages/app/src/worker/real-backend.ts` and `packages/app/src/client/scenario-table.ts`.
  - Running lanes, read 2026-11-30: `lane/m1-colony-fix` (diff against main) and `lane/m2-fn`
    (diff against main).
- Values: this ADR fixes structure, key names, formats and ownership. **It invents no
  biology.** Every number below is either a WAR-D value (`W:` plus the key, from
  `docs/design/war-numbers.md`) or a protocol or format constant.

---

## Summary of decisions

| # | Decision |
| --- | --- |
| 1 | The slice runs on the **M0 toy agents** (`colonyModel: "toy"`) on the surface. Nothing in the slice depends on the M1 exit gate. Combat logic sits behind a `CombatAdapter`, so M1 colonies can plug in later (§9). |
| 2 | **Identity is already in the data model.** Per-colony fields, the `colony` entity column, entrances with a colony and the snapshot `colony` byte all exist. The slice adds **no entity columns**: it reuses `hp`, `injury`, `task`, `taskState`, `taskTarget`, `taskTimer`, `deathCause`, `deathTick` and `Kind.CORPSE`. |
| 3 | **Combat:** engagements built from the spatial hash, up to 6 holders, local advantage clamped to `[min, 3]`, damage applied **simultaneously** (accumulate, then apply). Death leaves a corpse that winners carry home as food. Each colony has an alarm field (`PheromoneType.Alarm` = 2) that recruits nearby nestmates and idle nest ants. |
| 4 | **Home ground** uses the colony's own **Home field** as a proxy for territory marks. The swap point is one predicate, `isHomeGround`. M4.1 replaces it with field type 8, `Territory`. |
| 5 | **Raid:** a nest whose entrance zone stays dominated by enemies builds pressure, then is *breached* (its idle ants sortie and raiders loot its store), then is *raided out* (lost) when no defenders remain. **Outcome:** elimination, raided out, or a timeout decided by the ratio of ants alive. Nothing about the outcome is scripted. |
| 6 | **Control:** the player brushes for colony A with the existing `brush` intent, and the alarm brush reuses it with `pheromone: 2`, so no new intent is needed. The AI paints through the same `FieldSet.applyBrush` path, with the same caps, inside the sim. Observer mode means both colonies are AI. **Control is part of the scenario** (`-watch` ids), so replays stay exact without an input-log change. |
| 7 | **Data:** a new data kind `war.json` with `war.schema.json` holds combat, alarm, raid, AI and the per-colony profiles. War scenarios live in a new file `scenarios-war.json`. `hashedDataFor` adds `war` only for scenarios that have a `war` block. `tuning.json` and `tasks.ts` are **not touched**. |
| 8 | **Versions:** `SNAPSHOT_LAYOUT_VERSION` 4 → 5 (aggregates grow to 768 words with a colony table and a war header, and entity flag bits 4 FIGHTING and 5 INJURED). `PROTOCOL_VERSION` stays 5, `INPUT_LOG_VERSION` stays 5, `ENTITY_LAYOUT_VERSION` stays 3 and `SIM_ENTITY_LAYOUT_VERSION` stays 2. The **trail-toy golden hash does not change**; if it changes, that is a bug. |
| 9 | **Headless:** `fm war <scenario> --seeds N --jobs N [--gate] [--json]`; a CI gate on the symmetric win rate; a war golden log replayed in Node and three browsers; `war-bench-10k` (2 × 5,000 ants) at ≤ 10 ms mean on an idle machine, with a 25 ms gate in CI. |
| 10 | **Lanes:** C1 (the protocol contract, small) merges first. Then WAR-S and WAR-C2 run in parallel. WAR-S merges, and C2 wires the real backend and merges last. The edits to shared hot files are listed in §8 (about 40 lines in total). |

---

## 1. Context and options

Spec §8 and plan M4 want colony identity, lethal engagements, alarm recruitment, raids and AI
rivals that use the player's own levers. M4 proper needs M1 colonies (brood, stores, death path)
and M2 nests (tunnels for the linear-law test). Both are gated: `LIVING_SCENARIOS_ENABLED` is
`false` (`packages/app/src/client/scenario-table.ts`), and the M1 exit gate is open
(`docs/implementation-plan.md` Status). The owner wants to watch two colonies fight now.

| Option | For | Against |
| --- | --- | --- |
| A. Wait for M1 and M2, then build M4.1 and M4.2 | No throwaway work | Months away; does not meet the request |
| B. A war slice on M0 toy agents, with a combat core that does not depend on the agent model | Playable now; the core carries over to M4 | Toy ants have no stores or brood, so economy and raids are simplified |
| C. A scripted battle animation | Cheap | Not a simulation; violates spec pillar "emergent" |

**Decision: B.** The parts that carry over to M4 are the combat core, the alarm, raid pressure,
the AI rule engine, the data kind, the protocol words, the HUD and the colony tint. The parts M4
replaces are the toy adapter (§9) and the Home-field proxy for territory.

What already exists (verified in code):

- `FieldSet` has one field set per colony and type, and the toy `AntSystem` indexes fields by
  `colony[i]` (`ants.ts` constructor). So an ant follows only its own colony's trails already.
- Every scenario entrance has a `colony`, and `spawnInitialAnts` takes the colony from the
  entrance (`scenario.ts`).
- The `brush` intent carries `colony`. `validateIntent` accepts pheromones 0..8, so Alarm = 2 is
  accepted (`validate-intent.ts`).
- The entity columns `hp` (u16), `injury` (u8), `deathCause` and `deathTick` exist. So do
  `Kind.CORPSE`, `DeathCause.COMBAT` = 4 and `becomeCorpse` (`physiology.ts`).
- The snapshot already has a `colony` byte per entity (`snapshot-layout.ts`) and a `carried`
  byte. `CarriedType.CORPSE` = 4 exists.
- The toy data hash covers only `{schemaVersion, fields, ant}` of the tuning and the run's own
  scenario (`canonical.ts`). So new data that only war scenarios load leaves trail-toy unchanged.

---

## 2. Data

### 2.1 New kind `war` (`packages/data/src/war.json`, `packages/data/schema/war.schema.json`)

The file has one table per concern. Key names are binding. WAR-D supplies every value with a
source or marks it *des* (design value), following ADR-005 §4. If WAR-D needs another key, WAR-S
adds it to the schema. The unit suffixes are those of ADR-005 §3 and `packages/data/src/units.ts`.

```jsonc
{
  "schemaVersion": 1,
  "combat": {
    "contactRadiusCm": W, "contactCheckPeriodTicks": W,
    "holdersMaxCount": 6,                    // spec §8
    "heldNoFleeCount": W, "heldOutputFraction": W,
    "localAdvantageRadiusCm": W, "localAdvantageMaxRatio": 3, "localAdvantageMinRatio": W,
    "localAdvantageScanMaxCount": W,
    "damagePerMnPerSecondUnits": W,          // damage rate per Mn of bite force (design)
    "injuredBelowFraction": W, "injuredSpeedFraction": W,
    "fleeProb": W, "fleeCheckPeriodTicks": W,
    "carrierEngageFraction": W,
    "homeGroundMinUnits": W                  // Home-field threshold for isHomeGround (§3.4)
  },
  "corpses": { "corpseFoodUnits": W, "corpsePickupRadiusCm": W, "corpseDecayS": W },
  "alarm": {
    "field": { "typeId": 2, "halfLifeS": W, "diffusionD": W, "floorUnits": W,
               "chunkFreeSumUnits": W, "maxUnits": W, "brushMaxDepositUnits": W },
    "depositUnits": W, "burstUnits": W, "detectUnits": W, "recruitProb": W,
    "checkPeriodTicks": W, "giveUpS": W, "respondAggressionFraction": W,
    "nestSortieCount": W
  },
  "raid": {
    "radiusCm": W, "minAttackersCount": W, "dominanceRatio": W, "breachUnits": W,
    "pressureDecayFraction": W, "holdS": W, "lootUnits": W
  },
  "economy": { "reinforceFoodUnitsPerAnt": W, "reinforceMaxCount": W },   // 0 = off
  "outcome": { "maxDurationS": W, "timeoutWinRatio": W },
  "ai": {
    "periodS": W, "windowS": W, "maxStrokesPerPeriodCount": W,
    "strokeStrengthQ8": W, "strokeRadiusCount": W,     // ≤ BRUSH_STRENGTH_MAX, ≤ BRUSH_RADIUS_MAX
    "defendRadiusCm": W, "raidKillRatio": W, "raidMinAntsCount": W, "retreatLossRatio": W
  },
  "profiles": [
    { "id": "lasius_niger", "profileId": 1, "species": "lasius_niger",
      "biteForceMn": W, "armourFraction": W, "hpUnits": W, "speedCmS": W,
      "neutralGroundFraction": W, "homeGroundFraction": W, "raidSizeRatio": W,
      "sources": [...] },
    { "id": "tetramorium_caespitum", "profileId": 2, ... , "sources": [...] },
    { "id": "generic", "profileId": 0, ... }
  ]
}
```

- **The alarm field** has the same shape as a `tuning.fields.types` entry, so the same converter
  builds its `RuntimeFieldType` (§8, `runtime/tuning.ts`).
- **Profiles against species files.** When a profile names a `species` that has a species file,
  a rule test requires its `biteForceMn`, `armourFraction`, `speedCmS` and aggression fractions to
  equal that file's values (`lasius_niger.json` has them today). M4.5 moves *Tetramorium* into a
  species file and the profile becomes derived from it.
- **Home-ground bonus.** Spec §8 says "+20 % aggression" on home ground. The species file has
  `homeGroundFraction` 0.8 against `neutralGroundFraction` 0.3. The slice uses the profile's two
  fractions as they are. WAR-D picks the values and notes which reading it follows.
- `profileId` is fixed forever and mirrored in protocol `WarProfileId` (§5.3). The UI uses it to
  name a colony.
- Runtime conversion goes in `packages/sim/src/war/runtime.ts`: S → ticks, Cm → pu, Fraction and
  Prob → Q8 or Q16, Mn × rate → damage per tick in Q8. Nothing is converted in a tick.

### 2.2 Scenarios (`packages/data/src/scenarios-war.json`, exported as `WAR_SCENARIOS`, part of `ALL_SCENARIOS`)

`scenario.schema.json` gets an optional `war` block (added to `x-optional`):

```jsonc
"war": {
  "control": ["player", "ai"],              // per colony, length = colonyCount; "player" at most once
  "colonies": [ { "profile": "lasius_niger", "ants": W }, { "profile": "...", "ants": W } ],
  "arena": false                            // true: spawn scattered as EXPLORE, for the Lanchester test
}
```

Validator rules:

- `colonyModel` is `toy`.
- `2 ≤ colonyCount ≤ 4` (the aggregate table has 8 rows, but the slice ships 2-colony
  scenarios).
- Every colony has at least one entrance.
- `antCount` equals the sum of the colony `ants`, and `capacityAnts` covers it plus
  `reinforceMaxCount` per colony.
- Every `X-watch` scenario equals `X` except for `control`. A rule test enforces this, so the
  two layouts cannot drift apart.

| Id | Control | Layout (WAR-D) | Purpose |
| --- | --- | --- | --- |
| `war-symmetric` / `-watch` | player + AI / AI + AI | nests at opposite sides; the world is point-symmetric about its centre, piles in between, positions on 2 cm cell boundaries | fairness |
| `war-outnumbered` / `-watch` | as above | 1 : 2 ants (the player is the smaller side; owner question Q1) | square law, visible |
| `war-pavement` / `-watch` | as above | *Lasius niger* against *Tetramorium caespitum*, profiles only | species flavour |
| `war-duel` | AI + AI | small arena, about 2 × 20 ants placed close together, ends in under 2 sim minutes | e2e and the war golden |
| `war-arena-2to1` | AI + AI | `arena: true`, no piles, 2 : 1 | Lanchester test (tools only) |
| `war-bench-10k` | AI + AI | 2 × 5,000 ants | benchmark (tools only) |

The app lists the first six and `war-duel` (`?scenario=`). The arena and bench scenarios are
for tools only.

### 2.3 Data hash (`packages/data/src/canonical.ts`)

`hashedDataFor` keeps its toy branch and adds `war: stripNoHash(WAR_SCHEMA, files.war)` **only
when `scenario.war` is present**. `DataFiles` gains `war`. So trail-toy, the two-sources
scenarios and every living scenario keep their bytes. `DATA_BUNDLE_BYTES` (trail-toy) is
unchanged.

---

## 3. Sim (`packages/sim/src/war/**`)

### 3.1 Files

| File | Content |
| --- | --- |
| `war/runtime.ts` | `loadWarRuntime(war, scenario)`: converted constants and per-colony profile rows |
| `war/tasks.ts` | `WarTask = { RESPOND: 4, FIGHT: 5, RAID: 6, CARRY: 7, CORPSE: 8 }`. These are toy-space task ids. ADR-003 addendum item 1 owns 0–3; living `TaskId` is a separate id space |
| `war/state.ts` | `WarState`: counters, raid pressure, AI windows, outcome. Hash section `WAR` (tag 16) |
| `war/combat.ts` | `CombatCore`: holder counts, engage, flee, damage accumulation, simultaneous apply; independent of the agent model through `CombatAdapter` (§9) |
| `war/toy-adapter.ts` | `CombatAdapter` for M0 agents: task switches, speeds, `warCorpse`, home steering |
| `war/alarm.ts` | alarm deposits, sensing, RESPOND steering, nest sorties |
| `war/territory.ts` | `isHomeGround(colony, x, y, tick)`: own Home field ≥ `homeGroundMinUnits`. This is the only swap point for M4.1 |
| `war/raid.ts` | pressure, breach, loot, raided-out |
| `war/ai.ts` | rule-based controller per AI colony; paints through `FieldSet.applyBrush` |
| `war/outcome.ts` | elimination, raided out, timeout |
| `war/aggregates.ts` | `writeWarAggregates` (§5.2) |
| `war/snapshot.ts` | `writeWarEntityBits` (§5.4) |
| `war/install.ts` | `installWar(colony, warRuntime)`: spawns, systems, hash section, brush policy; returns `WarHandles` |

### 3.2 Systems, by phase (`SystemId` 26 COMBAT, 27 WAR_AI, 28 WAR, 29 WAR_SPAWN; reserved in `rng.ts`)

Each system is registered after the toy `AntSystem` systems of the same phase, so it runs after
them.

| Phase | System | Work |
| --- | --- | --- |
| decision | COMBAT | **H:** recount holders per victim from FIGHT ants' `taskTarget` (scratch `Uint8Array(capacity)`; touched list reset). **D:** per ant with `stepDt > 0`: FIGHT validates its target (alive, enemy, within reach) or is released; it rolls to flee every `fleeCheckPeriodTicks`, and cannot flee when it has `heldNoFleeCount` or more holders. RESPOND, RAID and CARRY steer. Eligible ants (EXPLORE, RETURN_EMPTY, RETURN_FOOD scaled by `carrierEngageFraction`, RESPOND, RAID) run a contact check when `due(i, tick, dt, contactCheckPeriodTicks)`: the first enemy worker within `contactRadiusCm` in `query3x3` order, at most `localAdvantageScanMaxCount` entries. They engage with probability neutral, home or respond aggression; a target with `holdersMaxCount` holders is refused. A victim that is not fighting turns on its attacker unless it flees. A carrier that engages or is held drops its load (counted as lost). **S:** speed 0 for FIGHT or held ants, otherwise the profile speed × `injuredSpeedFraction` if injured |
| movement | (toy `AntSystem`) | moves every worker by its heading and speed. War tasks lay no trail (§8, ants.ts) |
| interactions | COMBAT | **A:** per FIGHT ant with a valid target: L = clamp(nestmates / enemies within `localAdvantageRadiusCm`, min, max), counting itself and at most `localAdvantageScanMaxCount` entries. Damage per tick (Q8 int) = bite × (256 − armourQ8 of the victim's profile) >> 8 × L_Q8 >> 8 × dt, × `heldOutputFraction` if the attacker is held by 2 or more. Damage is added to scratch `dmg[victim]`, and `lastHit[victim]` = attacker colony (last writer in slot order). **B:** for touched victims in ascending slot order: `hp −= dmg`; injury flag when below `injuredBelowFraction`; `hp ≤ 0` → `warCorpse(i)`, colony deaths +1, kills +1 for `lastHit`. **C:** CARRY arrivals (home vector inside `entranceRadius`): corpse food or loot goes into the colony store, then the ant enters the nest. Corpse pickup: a non-carrying RESPOND, EXPLORE or RETURN_EMPTY ant within `corpsePickupRadiusCm` of an **enemy** corpse frees it (`ants.kill`) and becomes CARRY with `carriedType` CORPSE |
| physiology | WAR | corpse decay, staggered `due(i, tick, 1, 10)`: free corpses older than `corpseDecayS` |
| colony | WAR | every 10 ticks (`tick % 10 === 0`): census per colony (alive, inside, fighting, injured); raid evaluation per nest (§3.5); outcome (§3.6); reinforcement spawns if enabled (WAR_SPAWN draws) |
| colony | WAR_AI | each AI colony every `ai.periodS`, staggered by colony index: rules of §4 |

- **Alarm** (`war/alarm.ts`, within COMBAT):
  - **Deposits.** A FIGHT ant queues `depositUnits × dt` of its own colony's Alarm field each
    tick, and `burstUnits` once when it is first hit.
  - **Recruiting outside.** A non-fighting EXPLORE or RETURN_EMPTY ant samples its antennas
    every `alarm.checkPeriodTicks`. At or above `detectUnits` it switches to RESPOND with
    `recruitProb`.
  - **RESPOND.** The ant steers up the alarm gradient, using the antenna comparison and the
    sigmoid table that FOLLOW uses. Below `detectUnits` for `giveUpS` it goes RETURN_EMPTY.
  - **Nest sorties.** Every `alarm.checkPeriodTicks`, one sample of the colony's alarm at its
    entrance (the recruitment ring of `AntSystem.#ringBest`, mirrored in `alarm.ts`) releases up
    to `nestSortieCount` IDLE ants as RESPOND, in ascending slot order, each with a draw.
- **Corpses.** `warCorpse(i)` calls `becomeCorpse(cols, i, DeathCause.COMBAT, tick)`
  (`physiology.ts`) and then sets `task = WarTask.CORPSE`. The non-zero task keeps the corpse in
  the toy spatial hash (`rebuild` skips task 0), so pickup queries find it. The `ALIVE` flag
  stays set until the corpse is freed.
- **Determinism** (ADR-002):
  - integer and Q8 maths only, with the lint allow-list on `war/**`;
  - counter-based draws `rand(seed, systemKey(id, 0), tick, entityId, draw)`;
  - slot-order loops;
  - **damage is applied only after every attacker has dealt it** (passes A and B), so the
    colony with lower slots gets no first strike;
  - spawns interleave colonies A, B, A, B and then the remainder, so the slot parity of the two
    colonies is balanced.
- **No allocation in the tick path.** Scratch buffers (`holders`, `dmg`, `lastHit`, the touched
  list, the AI stroke `Int32Array` and one reusable `BrushIntent` object per AI colony) are sized
  at install. `packages/tools/src/zero-alloc.test.ts` adds `war-duel`.

### 3.3 State and hash (tag 16 `WAR`, section version 1)

Tags 12–15 stay free for M2 and MS.

**Words, in order:**

- the header: `state`, `winner`, `reason`, `endTick`, `playerColony`, `colonyCount`;
- per colony:
  - census: `alive`, `inside`, `fighting`, `injured`;
  - counters: `combatDeathsCum`, `killsCum`, `corpsesRetrievedCum`, `corpseFoodCum`,
    `lootInCum`, `lootOutCum`, `spentCum`, `foodLostCum`;
  - raid: `raidPressure`, `nestState`, `breachTick`, `holdTicks`;
  - AI: `deathsWin`, `killsWin`, `contactsWin`, `lastStrokeTick`, `strokesThisPeriod`;
  - a ring of the last 8 fight sites (x, y, tick) plus its head.

**Raw words only.** The section writes raw restorable words (ADR-007 §2.1). When M2-S brings
`StateSection.read`, WAR adds `read` and joins the save-continue test.

**Derived, not hashed:**

- the holder counts, `dmg`, `lastHit` and the touched list, all rebuilt inside each tick;
- the runtime constants.

**Food store.** The colony store is `stats.foodDelivered[c] + corpseFoodCum + lootInCum −
lootOutCum − spentCum`. It is derived from hashed words, so it is never stored twice.

### 3.4 Home ground

`isHomeGround(c, x, y, tick)` is true when the colony's Home field at the ant's position is at or
above `homeGroundMinUnits`. The Home marker is laid within `homeDepositRangeCm` of the nest (M0
decision, ADR-003 addendum item 6), so home ground is the area around the nest. That is what
spec §8 means before territory marks exist. Home ground raises the engage probability to the
profile's `homeGroundFraction` and divides `fleeProb` by the same ratio. It never adds damage
(spec §8). M4.1 replaces the body of the function with a per-colony `Territory` field (type 8)
laid by foragers, and the call sites stay as they are.

### 3.5 Raid

The raid is evaluated per nest every 10 ticks, within `raid.radiusCm` of the colony's entrance.

**Counts.**

- A = enemy workers alive, outside their nest and not carrying.
- D = own workers alive outside the nest.

**Pressure.**

- **Rise.** If A ≥ `minAttackersCount` and A ≥ `dominanceRatio` × max(D, 1), pressure rises by
  A − D, capped at `breachUnits`. `nestState` becomes UNDER_ATTACK.
- **Fall.** Otherwise pressure falls by `pressureDecayFraction`.

**Breach** (pressure = `breachUnits`): `nestState` becomes BREACHED.

- Every IDLE ant of the colony sorties as RESPOND, so the defenders pour out.
- A raider within `entranceRadius` takes `lootUnits` from the colony store, if there is any, and
  becomes CARRY. This is the "enters the nest" of the brief: toy nests have no interior.

**Raided out.** BREACHED with D = 0 and `inside` = 0 for `holdS` makes `nestState` RAIDED_OUT,
and the colony is out of the war.

Where attackers come from:

- RAID ants are RESPOND ants whose alarm gradient brings them within `raid.radiusCm` of an enemy
  entrance. They steer to that entrance.
- The gradient gets there because fighting moves there, or because an AI or the player paints an
  alarm stroke toward it (§4).

### 3.6 Outcome (`war/outcome.ts`)

The outcome is checked every 10 ticks after the raid step.

- **Ending.** A colony leaves the war when it has `alive` = 0 (*elimination*) or when its nest is
  RAIDED_OUT.
- **One colony left.** It wins, with reason 1 (elimination) or 2 (raided out), whichever removed
  the last rival.
- **No colony left in the same evaluation.** A draw.
- **Timeout.** At `maxDurationS` the reason is 3. The winner is the colony with the most alive,
  if it has at least `timeoutWinRatio` × the second colony's count; otherwise a draw.

Once the state is ENDED, the run goes on (the ants keep moving and the HUD keeps updating), but
the outcome words are frozen.

### 3.7 Brush policy

`installWar` replaces the `brush` intent handler (`sim.setIntentHandler`, after `installFields`).
It applies a brush only when `intent.colony === playerColony`. In observer scenarios
`playerColony` = 255, so every brush is ignored. The sim is the authority. The worker also
pre-checks (§6) so that the UI can report a refusal and the log stays clean. The handler runs in
war scenarios only, so toy runs keep the M0 handler.

---

## 4. AI controller (`war/ai.ts`)

Spec §13: "AI colonies run the same sim as the player's. Their only extra is a policy controller
that … paints the same brushes."

- **Inputs, own knowledge only.**
  - Its own census and its windows of deaths, kills and enemy contacts (counted in COMBAT
    contact checks).
  - Its ring of fight sites.
  - Public world objects: entrances and piles, which the player sees too.
  - It never reads enemy census, positions or fields.
- **Output.** At most `maxStrokesPerPeriodCount` strokes per period. Each stroke is a
  `BrushIntent` for its own colony: strength `strokeStrengthQ8`, radius `strokeRadiusCount`
  cells, at most `BRUSH_POINTS_MAX` points, applied with `fields.applyBrush(b, tick)` in the
  colony phase. A test validates every AI stroke with `validateIntent`, so the AI never exceeds
  a player brush.

**Rules**, evaluated in order, with the first match acting:

1. **Defend.** A fight site within `defendRadiusCm` of its own entrance → an alarm stroke from
   the entrance to that site.
2. **Raid.** `killsWin ≥ raidKillRatio × max(deathsWin, 1)` and `alive ≥ raidMinAntsCount`, or
   the census ratio to its own start count at or above the profile's `raidSizeRatio` → an alarm
   stroke from the latest fight site to the nearest enemy entrance.
3. **Contest.** A fight site at a pile with `killsWin ≥ deathsWin` → an alarm stroke from its own
   entrance to that pile.
4. **Retreat.** `deathsWin ≥ retreatLossRatio × max(killsWin, 1)` → a no-entry stroke over the
   latest fight site (spec §8 step 2: "the loser lays no-entry").

The windows roll over every `windowS`. A colony with control "player" runs no AI rules. Its nest
defence (alarm, sorties) is ant behaviour, so it still works.

---

## 5. Protocol (snapshot layout 5)

### 5.1 Versions (`packages/protocol/src/versions.ts`)

| Constant | Old | New | Why |
| --- | --- | --- | --- |
| `SNAPSHOT_LAYOUT_VERSION` | 4 | **5** | `AGGREGATE_WORDS` 512 → 768 (`AGGREGATE_BYTES` 3,072, so `ENTITY_COLUMNS_OFFSET` becomes 3,136); words 512–655 (§5.2); `EntityFlag` bits 4 and 5 |
| `PROTOCOL_VERSION` | 5 | 5 | no message changes: the overlay already takes `colony` and `PheromoneType.Alarm`, and the brush already takes `colony` and `pheromone` |
| `INPUT_LOG_VERSION` | 5 | 5 | no new record kind; the control mode is in the scenario id, which the log header carries |
| `ENTITY_LAYOUT_VERSION` | 3 | 3 | no new columns; the sim stays at `SIM_ENTITY_LAYOUT_VERSION` 2 |
| `WORLD_OBJECTS_FORMAT` | 4 | 4 | entrances already carry `colony` |

Why the aggregates grow instead of using words 471–511: the ADR-009 addendum ("What M2 takes
over") gives 471–511 to MS. A layout-5 block at 512+ leaves that space alone. The cost is 1 KB
per slot.

**Frozen helpers.** Following the existing pattern, layout-4 helpers are kept as `*_V4`
(`AGGREGATE_WORDS_V4`, `slotByteLengthV4`, `createSlotViewsV4`) with a frozen `snapshot-v4`
fixture.

**Version clash.** If another lane bumps the snapshot layout first, whichever lane merges second
takes the next number and adds an ADR-004 addendum.

### 5.2 Aggregate words (written by the sim, `war/aggregates.ts`, called from `writeAggregates`)

**Colony table**, words **512–639**: 8 rows × 16 words. Row `c` starts at `512 + 16c` and holds
zeros when `c ≥ colonyCount` or the scenario has no war.

| +k | Name | Meaning |
| --- | --- | --- |
| 0 | `ALIVE` | workers alive, inside and outside (corpses excluded) |
| 1 | `INSIDE` | IDLE in the nest |
| 2 | `FIGHTING` | task FIGHT |
| 3 | `INJURED` | injury flag set |
| 4 | `DEAD_CUM` | combat deaths |
| 5 | `KILLS_CUM` | enemies killed |
| 6 | `FOOD_STORE` | colony store, food units (§3.3) |
| 7 | `FOOD_DELIVERED_CUM` | forage deliveries |
| 8 | `CORPSES_RETRIEVED_CUM` | enemy corpses brought home |
| 9 | `RAID_PRESSURE_Q8` | pressure × 255 / `breachUnits` |
| 10 | `NEST_STATE` | 0 OK, 1 UNDER_ATTACK, 2 BREACHED, 3 RAIDED_OUT |
| 11 | `CONTROL` | 0 none, 1 player, 2 AI |
| 12 | `PROFILE_ID` | `WarProfileId` |
| 13 | `START_ANTS` | ants at tick 0 |
| 14–15 | reserved | |

**War header**, words **640–655**:

| Word | Name | Meaning |
| --- | --- | --- |
| 640 | `WAR_STATE` | 0 no war (every non-war scenario), 1 running, 2 ended |
| 641 | `WAR_COLONY_COUNT` | |
| 642 | `WAR_PLAYER_COLONY` | 255 = observer |
| 643 | `WAR_WINNER` | colony, 255 = draw or none yet |
| 644 | `WAR_END_REASON` | 0 none, 1 elimination, 2 raided out, 3 timeout |
| 645 | `WAR_END_TICK` | |
| 646 | `WAR_MAX_TICK` | timeout tick (for a countdown) |
| 647–655 | reserved | |

Words 656–767 are reserved for M4 (territory, fog, density statistics). Their names go in
`Agg` as `COLONY_TABLE_FIRST = 512`, `COLONY_ROW_WORDS = 16`, `WAR_STATE = 640` and so on.

**Codec.** `packages/protocol/src/war-panel.ts` holds `readWarPanel(agg): WarPanel` and
`writeWarPanel` (for the stub and fixtures). It is pure.

### 5.3 Enums (protocol)

- `EntityFlag`: add `FIGHTING: 16` (task FIGHT or held) and `INJURED: 32`.
- `WarProfileId = { GENERIC: 0, LASIUS_NIGER: 1, TETRAMORIUM_CAESPITUM: 2 }`, fixed forever.
- `WarEndReason`, `WarState`, `NestWarState` and `WarControl`, as in §5.2.

### 5.4 Visual codes in war scenarios (`writeWarEntityBits`)

These use only existing codes:

| Entity | `visual` | `carried` | flags |
| --- | --- | --- | --- |
| RESPOND or RAID worker | `WORKER` / `GUARD` (9) | 0 | |
| FIGHT worker | the toy code it had (outbound) | 0 | FIGHTING |
| held victim | unchanged | unchanged | FIGHTING |
| CARRY with a corpse | `WORKER` / `CARRYING_PREY` (3) | 4 CORPSE | |
| CARRY with loot | `WORKER` / `CARRYING_SUGAR` (2) | 1 | CARRYING |
| corpse | `CORPSE` / `FRESH` (0) | 0 | |
| injured (any task) | as above | as above | INJURED |

---

## 6. Client (WAR-C)

- **Worker.**
  - `real-backend.ts`: `writeSnapshot` calls `writeWarEntityBits(c, slot.flags, slot.visual,
    slot.carried, n)` after the toy loop when `c.war !== null`.
  - `DISPLAY_MAX_UNITS` gains `alarm` (a render-side choice).
  - `intent-validate.ts` refuses a brush whose colony is not `war.playerColony`, with a reason,
    using `brushColonyAllowed(c, colony)` from the sim.
- **Scenario table.** `SCENARIO_TABLE` lists the seven app war ids with their capacities. A
  `WAR_SCENARIO_TABLE` lists `{ id, colonyCount, control }` for the start menu. The existing
  scenario-table test checks it against `WAR_SCENARIOS`.
- **Render.**
  - New `render/src/colony-palette.ts` with one tint per colony. The ui-designer chooses the
    tints; they must be colour-blind safe and checked in light and dark themes.
  - The ant sprite tint comes from the snapshot `colony` byte when `WAR_STATE ≠ 0`. Trail-toy
    looks the same as now.
  - FIGHTING shows a steady ring marker (no flashing). INJURED is dimmed. Corpses use the
    existing CORPSE style. A carried corpse is drawn from the `carried` byte.
  - Overlays: an Alarm overlay, and Home shown as "territory", for one colony at a time with an
    A/B toggle. This avoids a protocol change to the `overlay` message.
- **UI.**
  - New `ui/src/war/`: a per-colony HUD card (alive, fighting, injured, dead, kills, food store,
    nest state, raid pressure bar), the end banner (winner or draw, the reason, the duration,
    "New battle" = the same scenario with seed + 1), and an observer badge.
  - The brush palette shows Alarm (key 4) in player war scenarios. Brush tools are hidden in
    observer scenarios.
- **i18n** (`en.ts` and `sk.ts`, through the `sk.ts` glossary; placeholders, `plural()`,
  `formatNumber()`):
  - `war.hud.title`;
  - `war.hud.{alive,inside,fighting,injured,dead,kills,food,raidPressure}`;
  - `war.nest.{ok,underAttack,breached,raidedOut}`;
  - `war.colony.name` `{index}` and `war.profile.{generic,lasiusNiger,tetramoriumCaespitum}`;
  - `war.banner.{wins,draw}` with `{colony}`;
  - `war.reason.{elimination,raidedOut,timeout}`;
  - `war.banner.duration` `{minutes}`;
  - `war.banner.newBattle`;
  - `war.mode.observer`;
  - `brush.alarm`;
  - `overlay.{alarm,territory}`;
  - `war.brushRefused`;
  - menu labels for the seven scenarios.
- **e2e**:
  - `war-duel` loads; both HUD cards show counts; the banner appears; zero console errors.
  - In observer mode a brush is refused.
  - The war golden replay runs in three browsers, with the expected hash read from its sidecar.

---

## 7. Headless, gates and budget (WAR-S, `packages/tools`)

- **`fm war <scenario> [--seeds N=20] [--jobs N] [--gate] [--json]`**
  - It runs `-watch` scenarios until the outcome, and refuses a scenario that has a player
    colony.
  - It runs in parallel like `colony-parallel.ts`.
  - **Per seed:** winner, reason, end tick, ants alive at the end, combat deaths, kills and
    corpses retrieved per colony.
  - **Summary:** win rate per colony with a 95 % Wilson interval, the draw rate, the median and
    p90 of battle duration (sim minutes), and mean casualties per colony.
- **Gates** (the bands are WAR-D's; the values below are only the shape):

  | Gate | Test | Where |
  | --- | --- | --- |
  | G1 fairness | `war-symmetric-watch`, 10 seeds: A's decisive win rate in `W:fairnessBand10` | CI (`pnpm test:war`) |
  | G1′ fairness | the same with 40 seeds, band `W:fairnessBand40` | `fm war … --gate` before merge |
  | G2 square law | `war-arena-2to1`, 20 seeds: the larger side wins ≥ `W:arenaWinMin`, and its surviving fraction is nearer √(1 − ¼) ≈ 0.87 (square law) than 0.5 (linear law), band `W:squareSurvivorBand` | unit-level test in tools |
  | G3 visible asymmetry | `war-outnumbered-watch`, 20 seeds: the larger colony wins ≥ `W:outnumberedWinMin` | `fm war --gate` |
  | G4 determinism | war golden `packages/tools/fixtures/golden/war-duel.flg` + `.flg.json`, replayed in Node and three browsers (`pnpm golden:update:war` regenerates it) | CI |
  | G5 trail-toy unchanged | the existing golden passes without regeneration | CI |
  | G6 budget | `fm bench war-bench-10k --gate --max-ms 10` on an idle machine; CI gate 25 ms like `bench-20k`; quote the load average | CI + idle run |
  | G7 no allocation | zero-alloc probe on `war-duel` | `pnpm check` |
  | G8 combat units | two identical ants in a duel take equal damage in the same tick (simultaneity); holder cap 6; L clamped; flee blocked when held; corpse kept in the hash; brush for a non-player colony ignored | `pnpm check` |

- **The linear law** in a one-cell tunnel (plan M4 exit gate) needs walls, so it waits for M2
  nests and M4 proper. It is not part of the slice.
- **Cost estimate** at 10,000 ants:
  - contact checks: 2,000 ants per tick at a period of 5, × at most 16 entries;
  - fighters: each runs one advantage query, at most `localAdvantageScanMaxCount` entries;
  - one O(n) holder pass.
  The aim is ≤ 2 ms on top of the M0 kernel (about 3 ms at 10,000 ants, judging from
  6.1–6.2 ms at 20,000 in the plan Status). The Alarm fields are local and short-lived. The AI
  paints at most `maxStrokesPerPeriodCount` strokes.

---

## 8. Edits to shared files (rebase list)

Everything else is in new files. "Lines" is an upper estimate of the change.

| File | Owner lane | Change | Lines | Running lane touching it |
| --- | --- | --- | --- | --- |
| `packages/sim/src/ants.ts` | WAR-S | toy `#decide`: `else if (tk <= Task.RETURN_EMPTY) this.#goHome(…)`; toy `#interact`: home-arrival branch only for `tk <= Task.RETURN_EMPTY`. No-ops for toy runs (no task > 3 exists) | 4 | M1-COLONY-FIX (+13, living branches only) |
| `packages/sim/src/scenario.ts` | WAR-S | `Colony.war: WarHandles \| null` (`null` in both loaders); toy loader: `if (scenario.war) colony.war = installWar(…)` **instead of** `spawnInitialAnts` | 10 | M1-COLONY-FIX (no diff today) |
| `packages/sim/src/fields.ts` | WAR-S | `FieldSetOptions.extraTypes?: readonly RuntimeFieldType[]`, appended to the type list; the constructor's type lookup goes through a list instead of the three-way ternary | 8 | none |
| `packages/sim/src/runtime/tuning.ts` | WAR-S | `export` the existing `fieldType()` converter | 1 | none |
| `packages/sim/src/aggregates.ts` | WAR-S | `if (c.war !== null) writeWarAggregates(c.war, out, offset)` | 2 | none |
| `packages/sim/src/rng.ts` | WAR-S | SystemIds 26–29 | 4 | none |
| `packages/sim/src/index.ts` | WAR-S | exports from `war/index.ts` | 2 | — |
| `packages/data/src/{index,canonical,validate}.ts`, `schema/scenario.schema.json`, `generated/types.ts` | WAR-S | `WAR`, `WAR_SCENARIOS`, `DataFiles.war`, the conditional hash, the `war` block (`pnpm gen:data`) | ~40 | M1-COLONY-FIX edits `tuning.schema.json` and `generated/types.ts`: regenerate after rebase, never hand-merge |
| `packages/protocol/src/{versions,snapshot-layout,index}.ts` | WAR-C (C1) | §5 | ~60 | none |
| `packages/app/src/worker/{real-backend,intent-validate}.ts` | WAR-C (C2) | §6 | ~25 | **M2-FN** (`intent-validate.ts` +19) |
| `packages/app/src/main.ts`, `packages/render/src/renderer.ts`, `packages/ui/src/{hud.tsx,hud-store.ts,index.ts,i18n/en.ts,i18n/sk.ts}` | WAR-C (C2) | mount the HUD and banner, colony tint hook, overlay toggle, strings | ~80 | **M2-FN** (main +353, renderer +270, hud, i18n +150 each) |
| `.github/workflows/ci.yml`, `package.json` scripts | WAR-S | `test:war`, `golden:update:war`, the war bench gate | ~15 | none |

Not touched: `tuning.json`, `tuning.schema.json`, `tasks.ts`, `store.ts`, `sim.ts`,
`spatial-hash.ts`, `scheduler.ts`, `scenarios.json`, the input log, world objects.

**Golden.** The trail-toy hash stays unchanged by construction, for these reasons:

- no hashed data of trail-toy changes;
- no new hash section is registered in a toy run without `war`;
- no new RNG draw happens in the toy path;
- the `ants.ts` guards are unreachable in toy runs;
- `extraTypes` is empty;
- the entity layout is unchanged.

A changed trail-toy hash is a bug. `pnpm golden:update` must not be run for this slice.

---

## 9. Path to M4 with living colonies

`CombatCore` sees ants only through:

```ts
interface CombatAdapter {
  eligible(i: number): boolean;                       // may engage now
  aggressionQ8(i: number, homeGround: boolean): number;
  onEngage(i: number, targetId: number): void;        // toy: task FIGHT; living: GUARD lane, FIGHT state
  onRelease(i: number, fled: boolean): void;          // toy: RESPOND or RETURN_EMPTY
  onDeath(i: number, killerColony: number): void;     // toy: warCorpse; living: DeathSystem.die(i, COMBAT)
  baseSpeed(i: number): number;
}
```

The steps M4 takes, each in its own lane after the M1 exit gate (and after M2 for nests):

1. **WAR-L living adapter.**
   - FIGHT, RESPOND and RAID become states of the living GUARD task (`TaskId.GUARD` = 4,
     ADR-008 §e.1).
   - Deaths go through `die()`.
   - Enemy corpses become `PREY_LOAD` carried to the store (`StoreApi.deposit`).
   - Loot uses `StoreApi.withdraw`.
   - Profiles are read from species castes (`biteForceMn` and `armourFraction` already exist in
     `lasius_niger.json`).
2. **M4.1:**
   - territory field type 8 replaces the body of `isHomeGround`;
   - scent vectors (`scentIndex` column) replace "colony differs" in the enemy test.
3. **M4.3:** the ladder steps "ritual display" and "border" are added as states before FIGHT.
   The raid enters through a portal (ADR-006 §5) instead of a breach at the entrance.
4. **M4.4:** the AI moves policy sliders as well as brushes. It keeps the rule shape of §4, per
   species.
5. **M4.8:** `fm war` grows into the nightly harness of AI-only gardens.

The colony table (512–639) and the war header are meant to stay. M4 fills them for living
colonies too.

---

## 10. Lane split and contracts

### 10.1 Order

```
C1 protocol contract (frontend-dev, ~½ day) ──► merged
        │
        ├──► WAR-S sim + data + tools (developer) ──────────────► merge ─┐
        └──► WAR-C2 render/ui/app on the stub (frontend-dev) ──► wait ──┴► C2 wires real backend, e2e ► merge
WAR-D (game-designer) war-numbers.md ──► values into war.json (WAR-S commits them)
```

- **C1** can start now. It touches only `packages/protocol`, which no running lane edits. Its
  content:
  - the versions;
  - the layout-5 constants and `*_V4` helpers;
  - `Agg` names;
  - `EntityFlag` bits;
  - the enums;
  - `war-panel.ts` with a v5 fixture;
  - `stub-v2-backend` writing a synthetic war panel for `stub:` scenarios.
  The stub stays in `app`, and C1 may touch it, but M2-FN edits that file, so the stub part
  waits for M2-FN to merge, or goes into C2.
- **WAR-S** can start now on `war/**`, `war.json`, `scenarios-war.json` and tools, with
  placeholder values. The aggregate writer and `writeWarEntityBits` need C1 merged.
- **The edits to shared sim files (§8)** go in WAR-S's last commits. WAR-S rebases on main after
  M1-COLONY-FIX merges, or, if WAR-S is ready first, merges first and tells M1-COLONY-FIX (its
  conflict is at most `ants.ts`, 4 lines). Nothing in the slice waits for the M1 **exit gate**.
  Only the living adapter (§9 step 1) does.
- **WAR-C2** builds the new files (`ui/src/war/**`, `render/src/colony-palette.ts`, the strings
  in a separate commit) against the stub now. It touches `main.ts`, `renderer.ts`, `hud.tsx`,
  `i18n/*.ts` and `intent-validate.ts` **only after M2-FN merges**. It wires `real-backend.ts`
  after WAR-S merges.

### 10.2 Contract between WAR-S and WAR-C

From `@formicarium/sim` (worker path only; the main thread still never imports sim):

```ts
interface Colony { /* existing */ readonly war: WarHandles | null }
interface WarHandles {
  readonly colonyCount: number;
  readonly playerColony: number;   // 255 = observer
  readonly state: WarState;        // read-only use outside sim
}
function writeAggregates(c: Colony, out: Int32Array, offset?: number): void;  // also writes 512–655
function writeWarEntityBits(c: Colony, flags: Uint8Array, visual: Uint8Array,
                            carried: Uint8Array, n: number): void;            // §5.4; ORs flags
function brushColonyAllowed(c: Colony, colony: number): boolean;              // worker pre-check
```

On the wire, from `@formicarium/protocol`: snapshot layout 5. The aggregate words are in §5.2
(read with `readWarPanel`), the entity flags and visuals in §5.3–5.4, and `PheromoneType.Alarm`
= 2 is used for overlays and brushes. There are no new messages.

### 10.3 Definition of done (both lanes)

- `pnpm check` passes, plus `pnpm e2e` for WAR-C2 and whenever the war golden changes.
- G1–G8 pass.
- The trail-toy golden is untouched.
- An ADR-004 addendum records snapshot layout 5. An ADR-003 addendum records the `WarTask` ids
  4–8 in toy space.
- Then reviews by `tester` (sim probes, mutants on `combat.ts`), `code-reviewer` and `tester-ui`
  (both colonies tinted and readable in three browsers, the banner, the observer mode, EN and
  SK).
- A preview deploy needs the owner's approval.

---

## 11. Risks

| Risk | Signal | Response |
| --- | --- | --- |
| Slot-order bias breaks fairness | G1′ outside the band | Check that damage is simultaneous and spawns interleave; then randomise the start of the holder-join order per tick with a draw |
| Colonies never meet (each locks onto its own pile, as in the M0 equal-distance result) | timeouts dominate G1 | WAR-D layout: the richest pile in the middle, the side piles small; AI Contest rule |
| Battles snowball within seconds or never end | median duration outside `W:durationBand` | tune `damagePerMnPerSecondUnits`, `fleeProb`, `raid.breachUnits`; keep the `maxDurationS` cap |
| Field budget blown by Alarm | field-step p95 rises in `war-bench-10k` | a short `alarm.field.halfLifeS`; a cap on deposits per tick through `depositUnits`; `chunkCap` |
| Snapshot layout number clash with another lane | two layout-5 PRs | the second to merge takes 6 and adds an addendum (§5.1) |
| Rebase churn in client hot files | M2-FN still open when C2 is ready | C2 keeps its code in new files until M2-FN merges (§10.1) |

---

## 12. Open questions for the owner

| # | Question | Default if unanswered |
| --- | --- | --- |
| Q1 | In `war-outnumbered`, should the player lead the **smaller** colony (a challenge) or the larger one? | smaller |
| Q2 | Should food turn into new ants during a battle (`economy.reinforceFoodUnitsPerAnt`)? It makes war "economic" (spec §8), but battles get longer. | off in `war-symmetric` and `war-outnumbered`, WAR-D decides for `war-pavement` |
| Q3 | Target battle length at 1× | WAR-D proposes `W:durationBand`; the UI offers 3× and 10× |
| Q4 | Release: a preview branch deploy (`war-preview`) once G1–G8 pass? Each deploy needs its own approval. | ask when ready |
