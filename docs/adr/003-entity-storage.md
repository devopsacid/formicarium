# ADR-003: Entity storage and tick scheduler

- Status: Accepted
- Date: 2026-11-28
- Governs: M0.3 kernel (entity store, scheduler, speed levels), M0.4 world tables, M0.5 chunk
  table, M0.6 agent; every later system that adds columns
- Sources: `docs/spec.md` §12 stack ("data-oriented ECS on typed arrays"), §13 tick order,
  "Entity components", level of detail; `docs/implementation-plan.md` §3 item 7, §5 core rules,
  D3; ADR-001 (ticks), ADR-002 (formats, RNG, hash)

## Context

Spec §12 and §13 require structure-of-arrays columns, zero garbage in the tick loop, a fixed
deterministic tick order, staggered work, and a reduced-detail path at 10× ("far-zone agents
tick at one fifth the rate with five-fold step sizes") that must replay exactly (plan §3 item 7).

## Decision

### 1. Store

One `ColumnStore` per entity family. M0 has one, **ants** (`storeId 0`); it holds workers, and
from M1 queens, males, gynes and brood (`kind` column). Animals get their own store in M3
(`storeId 1`) with the same machinery and their own registry.

- All columns live in one `ArrayBuffer` sized at init: `capacity` slots, each column at an
  8-byte-aligned offset, in registry order. Capacity is fixed for the run (scenario value; M0
  default 32,768; max 262,144). A spawn beyond capacity is rejected deterministically and counted
  in the aggregates (ADR-004).
- **Entity id** (uint32): `id = gen * 2^18 + index`, `index` 18 bits, `gen` 1..16,383. `NONE = 0`
  is never a valid id. On free: `gen = gen === 16383 ? 1 : gen + 1`. `isAlive(id)` checks
  `flags & ALIVE` and `gen[index] === id >>> 18`.
- **Allocation:** lowest free index first, from a free bitset (`Uint32Array`, bit set = free;
  lowest set bit via `31 − Math.clz32(w & −w)`). `hwm` = 1 + highest index ever allocated; it
  never decreases during a run. Systems iterate `[0, hwm)`.
- **Deferred structural changes:** `kill(i)` sets `DYING` at once (later phases skip the entity)
  and queues `i`; `spawn(kind, init)` appends to a fixed-size spawn queue. The commit step after
  phase 10 frees queued indices in ascending order (zero every hashed column, bump `gen`, set the
  free bit), then allocates spawns in queue order. Births and deaths of tick t are in the
  snapshot of tick t. A slot reused in the same tick gets a new `gen`, which tells the renderer
  not to interpolate (ADR-004).

### 2. Column registry, layout version 1

Registry order is hash, save and snapshot-source order. It is append-only; any change bumps
`ENTITY_LAYOUT_VERSION`. All columns below are allocated from M0 so layout 1 already contains the
spec §13 components; M0 systems write only the rows marked M0, the rest stay zero.

| # | Column | Type × lanes | Unit / meaning | Written from |
| --- | --- | --- | --- | --- |
| 1 | `gen` | Uint16 | generation | M0 kernel |
| 2 | `flags` | Uint8 | bit0 ALIVE, bit1 DYING, bit2 FAR, bit3 CARRIED (by another ant), bits 4–7 reserved | M0 |
| 3 | `kind` | Uint8 | 1 worker, 2 queen, 3 male, 4 gyne, 5 brood | M0 (worker) |
| 4 | `nextStepTick` | Uint32 | scheduler, §4 | M0 |
| 5–6 | `posX`, `posY` | Int32 | pu (1/256 cm) | M0 |
| 7 | `layer` | Uint8 | 0 surface, 1 indoor, 2..255 nest cross-sections (D3, ADR-006) | M0 (always 0) |
| 8 | `heading` | Uint16 | binary angle | M0 |
| 9 | `speed` | Uint16 | 1/4096 cm per tick, current | M0 |
| 10–12 | `species`, `caste`, `size` | Uint8 | species index, caste index, size in 0.05 mm | M1 |
| 13 | `hp` | Uint16 | hit points, unit from ADR-005 | M1 |
| 14–15 | `birthTick`, `lifespanTicks` | Uint32 | age = tick − birthTick (no per-tick write) | M1 |
| 16–17 | `crop`, `reserve` | Int32 | energy fixed point (ADR-005) | M1 |
| 18 | `carriedType` | Uint8 | 0 none, 1 food (M0), later item kinds | M0 |
| 19 | `carriedAmount` | Int32 | food amount fixed point | M0 |
| 20 | `task` | Uint8 | M0: 1 explore, 2 return-with-food, 3 return-empty | M0 |
| 21 | `taskTarget` | Uint32 | entity id, or `0x80000000 + tableIndex` for a pile or entrance | M0 |
| 22 | `taskState` | Uint8 | state-machine state within a task | M0 |
| 23 | `taskTimer` | Uint16 | ticks | M0 |
| 24 | `thresholds` | Uint8 × 8 | Q8 per task, lanes `[8i … 8i+7]` | M1 |
| 25–26 | `homeX`, `homeY` | Int32 | home vector in pu (nest minus believed position) | M0 |
| 27 | `lastTrail` | Float32 | last sampled trail strength | M0 |
| 28 | `colony` | Uint8 | colony index (M0: 0) | M0 |
| 29 | `scentIndex` | Uint16 | index into colony scent table | M4 |
| 30–31 | `infection`, `injury` | Uint8 | level; flag bits | M2, M4 |
| 32 | `toxin` | Uint16 | toxin load | M5 |
| 33 | `broodStage` | Uint8 | 0 egg, 1 larva, 2 pupa | M1 |
| 34 | `broodProgress` | Uint16 | Q16 fraction of current stage | M1 |
| 35 | `broodFed` | Int32 | protein received, fixed point | M1 |
| 36 | `destinedCaste` | Uint8 | caste index | M1 |
| S1 | `stepDt` | Uint8 | scratch: ticks covered this tick, 0 = skip; not hashed, not saved | M0 |

About 90 bytes per slot: 2.9 MB at 32,768 slots. Scratch columns (prefix S) sit after the hashed
block and are excluded from hash and save.

### 3. Other sim tables (fixed size, part of the hash)

- `FoodPiles` (M0, max 64): `x, y` Int32 pu, `layer` Uint8, `radiusPu` Int32, `amount` Int32.
  Piles are table rows, not entities.
- `Entrances` (M0, max 16): `x, y`, `layer`, `colony`.
- `FieldChunks`: a pool of `MAX_FIELD_CHUNKS` (default 1,024 = 16 MB) buffers of 64 × 64 Float32,
  plus a key table sorted ascending. Key (exact integer < 2^44):
  `((((layer * 256 + colony) * 16 + type) * 4096 + cy) * 4096 + cx)`, with `cx = x >> 15`.
  Per chunk: key, pool index, `lastUpdateTick` (Uint32). Insert by binary search; pool slots
  lowest-free-first. A deposit that would exceed the cap is dropped and counted.

### 4. Tick scheduler

```ts
export const TICK_PHASES = [
  'intents', 'env', 'fields', 'sensing', 'decision', 'movement',
  'interactions', 'physiology', 'colony', 'population', 'commit', 'publish',
] as const; // spec §13 order; 'commit' (§1 deferred changes) inserted before 'publish'

export interface TickContext {
  readonly tick: number;          // uint32
  readonly seed: number;
  readonly reducedDetail: boolean; // true while speed level is 10 (ADR-004 intent)
  readonly focus: FocusRect;       // chunk rect + layer, set only by intents
}
export interface System { readonly id: SystemId; run(ctx: TickContext, w: World): void }
```

**Step pre-pass** (end of phase 1, after intents applied), for every alive, non-DYING slot `i`:

```ts
if (tick < nextStepTick[i]) { stepDt[i] = 0; continue; }
const far = ctx.reducedDetail && isFar(i, ctx.focus);
const dt = !far ? 1 : (flags[i] & FAR) ? 5 : 1 + ((i + tick) % 5);   // first far step spreads phases
far ? (flags[i] |= FAR) : (flags[i] &= ~FAR);
stepDt[i] = dt; nextStepTick[i] = tick + dt;   // the step covers ticks [tick, tick + dt − 1]
```

- `isFar`: `layer[i] !== focus.layer`, or chunk `(posX >> 15, posY >> 15)` lies outside the
  focus rectangle grown by `FOCUS_MARGIN_CHUNKS = 1`. Membership changes only on an entity's own
  step tick, so leaving 10× needs no catch-up: prepaid steps run out within 4 ticks.
- Phases 4–8 process slot `i` only when `stepDt[i] > 0` and scale per-tick quantities by `dt`
  (displacement, metabolism, timers). Interactions see far agents only on their step ticks.
- Spawned entities get `nextStepTick = tick + 1`.
- **Staggered cadences** use the slot index (not the generational id) and a step window:
  `due(i, tick, dt, n) = ((n − ((i + tick) % n)) % n) < dt`, true if some tick in the window has
  `(i + τ) % n === 0`. Task re-evaluation: `n = 10` (spec §13). With dt = 1 this is the plan's
  `(id + tick) mod n` rule.
- Chunk-staggered work (environment slow tick, M3) runs on `(chunkIndex + tick) % 50 === 0`;
  diffusion on `tick % 5 === 0` over all chunks; population models on `tick % 100 === 0` (M3).
- `i + tick` < 2^53, so `%` is exact; never coerce `tick` with `| 0`.

### 5. Iterating

```ts
const { flags, stepDt, posX, posY, heading, speed } = store.cols; // hoist columns to locals
for (let i = 0, n = store.hwm; i < n; i++) {
  const dt = stepDt[i];
  if (dt === 0) continue;                       // dead, DYING, or not due
  // read and write row i only; queue pair effects (ADR-002 §6)
}
```

No closures, objects or arrays are created per entity per tick. Systems receive column views,
never the store object in hot loops.

## Consequences / open points

1. Decided: positions carry `layer` from M0 (always 0), so D3 changes cost only M2 work.
2. Decided: the 10× near/far split is based on a focus rectangle that the UI sends as a logged
   intent (ADR-004), not on live camera state. Replays at mixed speeds are exact. The spec ties
   the far zone to the camera (§13); the intent carries that camera, quantised to chunks.
3. 1× and 3× give identical hashes; 10× differs by design. M0.3 tests both facts plus a replay
   that switches 1× → 10× → 1×.
4. Far agents render with 5-tick jumps at 10×; accepted for M0.
5. Allocating all spec columns now means M1 adds only the columns the spec does not list; each
   addition bumps the layout version and the recorded fixtures (plan §8).
6. Brood as rows in the ant store wastes motion columns for brood (~30 bytes each). Accepted;
   revisit if brood counts exceed 50 % of capacity.

## Addendum 2026-11-28: as built, and M1 changes

Checked against main `5436f27`. The original text above is not changed; where the two disagree,
this addendum wins.

1. **Task ids as built.** The M0 `task` column (`packages/sim/src/tasks.ts`) holds:

   | Id | Name | Meaning |
   | --- | --- | --- |
   | 0 | IDLE | inside, at the entrance; the value after spawn |
   | 1 | EXPLORE | `taskState` SEARCH 0 or FOLLOW 1 |
   | 2 | RETURN_FOOD | |
   | 3 | RETURN_EMPTY | |

   Section 2's "1 explore, 2 return-with-food, 3 return-empty" omitted IDLE. In entity layout 2,
   ADR-008 §e.1 makes these the states of the FORAGE task (task id = threshold lane + 1).
2. **Spawn queue.** `createScenarioSim` sizes the spawn queue as `max(4096, antCount)`, so a
   20,000-ant scenario commits all its initial ants in the first tick (commit `80378b2`). The
   store default stays 4,096.
3. **Commit placement.** `Sim.step` calls `ants.commit(t)` at the start of phase 10 (`commit`),
   before any system registered there runs. This is as specified.
4. **Food piles.**
   - `WorldTables` piles have an extra `qualityQ8` column (Uint8, 0..255). It scales the food
     trail laid by carriers, and is hashed in WORLD (6 words per pile: x, y, layer, radius,
     amount, quality).
   - Amounts are Int32 "units" in M0.
   - ADR-008 §a.5 adds `nutrient`, `food`, Amount64 stock, cap and renewal.
5. **Spatial hash.**
   - `rebuild` leaves out ants with `task === IDLE`, which sit inside the nest at the entrance.
   - The counting sort is split into a count pass and a lazy `order()` that runs only when a
     query needs it.
   - ADR-008 §b.3 replaces it with a layered hash that keeps the M0 inclusion rule only for toy
     scenarios.
6. **Agent behaviour added during M0** (no other ADR covers M0.6). All values are tunables in
   `tuning.json`:
   - The home marker is laid only within `homeDepositRangeCm` of the nest.
   - A follower whose heading points toward the nest turns around (`followHomewardLimitBam`). A
     follower that reaches the nest at least `nestReenterAfterS` after leaving goes inside.
   - No-entry repels carriers as well as foragers: a carrier turns away and stops steering home
     on that tick.
   - An explorer that finds a pile empty lays no-entry (`emptyPileNoEntryUnits` per tick) and
     goes home.
7. **Reduced detail.** The emergence gate (`pnpm test:emergence`) runs at 1× only, with no
   `speed` intents. The 10× path is covered by the scheduler and replay tests (Consequence 3), so
   no emergence result is claimed at 10×.
8. **Consequence 6 revisited (brood).** The numbers file gives about 1.3 brood per worker
   (`docs/design/m1-colony-numbers.md` §4.1), which is over the 50 % threshold set above.
   ADR-008 §c.1 nevertheless keeps brood as entities, for these reasons:
   - individual feeding, cannibalism order, eclosion in place, raids and inspect all need them;
   - living scenarios set capacity to about 2.5 × the target adults (65,536 for 20,000 adults);
   - if the benchmark fails, eggs alone fall back to a cohort table.
9. **Layout 2** (ADR-008 §i.4):
   - columns 37 `deathCause` (Uint8) and 38 `deathTick` (Uint32) are appended;
   - scratch column S2 `contactTick` is added;
   - `Kind.CORPSE = 6` is added;
   - workers' `birthTick` is read as a uint32 modular age, `(tick − birthTick) >>> 0`, so founders
     can be "born" before tick 0;
   - brood, queens and corpses reuse existing columns per kind (ADR-008 §c.2).
10. **War task ids** (2026-11-30, ADR-011 section 3.1, lane WAR-S). The toy task space `Task` 0-3 gets
    five more ids, defined in `packages/sim/src/war/tasks.ts` and used only by scenarios with a `war`
    block: `WarTask.RESPOND = 4`, `FIGHT = 5`, `RAID = 6`, `CARRY = 7`, `CORPSE = 8`. The living
    `TaskId` stays a separate id space. `AntSystem` ignores tasks above 3 (two guards in `ants.ts`),
    and `LayeredSpatialHash` keeps every non-zero task, so a `CORPSE` slot stays in the hash for
    pickup queries. No entity column is added; `SIM_ENTITY_LAYOUT_VERSION` stays 2. SystemIds 26-29
    (`COMBAT`, `WAR_AI`, `WAR`, `WAR_SPAWN`) and hash tag 16 (`WAR`) are taken by the war.
11. **Zero-allocation probe measures new and old space only** (2026-12-11, lane CI-N26B). The probe in
    `packages/tools/src/zero-alloc.test.ts` sums `new_space` and `old_space` used bytes from
    `v8.getHeapSpaceStatistics()` and subtracts a sampler cost measured on the running heap (about
    3.3 KB), instead of reading `used_heap_size`. `code_space` and `trusted_space` (bytecode,
    optimised code) grow by 3 to 60 KB on the tick where V8 installs compiled code (Node 26.14.0:
    62 KB on `war-bench-10k`, 33 KB on `bench-20k-living`); that is JIT output, not a tick-path
    allocation. The bounds (median 300, p90 3000) and both mutants are unchanged: the mutants measure
    medians of 320,632 (`bench-20k`, 5,000 objects per tick) and 131,816 (`war-bench-10k`, 2,000),
    the same on Node 22 and Node 26. Trigger: the Node 26 check job failed on CI run 48631885267 with
    p90 16 to 201 KB in all five cases while the medians stayed under 300. That failure was not
    reproduced locally (Node 26.14.0, 12 full runs under contention, no failures; worst p90 1,048).
    If it recurs, the next step is a CI log with a per-space breakdown (`getHeapSpaceStatistics()`
    deltas on the spike ticks).
12. **M2-PERF: `bench-20k-nest` tick budget, partly met** (2026-12-11, lane M2-PERF; ADR-006 section 13 gates
    `bench-20k-nest` at 10 ms mean and +1 ms over `bench-20k-living`). Host load 1.1 to 1.3 (1 min), 8 cores,
    Node 22.22.1, `fm bench <scenario> --ants 20000`, paired runs, median of 3:

    | Measure | Before (main 88133d7) | After | Change |
    | --- | --- | --- | --- |
    | `bench-20k-living` tick | 11.45 ms | 11.65 ms | noise (no change made on its path) |
    | `bench-20k-nest` tick | 16.07 ms | 14.89 ms | -1.2 ms |
    | Delta nest minus living | +4.6 ms | +3.2 ms | -1.4 ms |
    | nest decision | 8.33 ms | 7.32 ms | -1.0 ms |

    **Not met:** the nest is 4.9 ms over the 10 ms bound and 2.2 ms over the +1 ms bound. Living is itself over
    10 ms (back-to-back runs 10.5 to 11.7 ms; PERF-JS recorded 10.8 to 11.0 ms), so the absolute bound needs
    an owner decision on the M1 tail as well. Changes (all hash-identical: `trail-toy`, `war-duel`, `m1-colony`
    and the `m2-nest` golden save are unchanged, `pnpm check` passes):
    - `NurseSystem.#seekRoom` and `DigSystem.#autoMark` scan every slot (`hwm` is about 45,700); the scan reads
      the columns through locals instead of `c.<column>` each iteration: `#seekRoom` 0.64 to 0.36 ms self,
      `#autoMark` 0.23 to 0.12 ms;
    - `NestTable.nearPortal` returns false at once when `|y|` exceeds the radius (entrances sit on the ground
      line), which is true for most of the ants in LEAVE; about 0.04 ms.

    Profile (`node --cpu-prof`, self ms per tick, nest vs living), the nest's extra cost after the changes:
    `#steerLeave` 0.67 (living 0.03), `flowfield.steer` 0.47 (0.08), `#seekRoom` 0.36, `#steerUnload` 0.12,
    `#steerInNest` 0.15 (0.06), `#autoMark` 0.12, `applyPending` 0.18 (0.02), `#forageInteract` 1.00 (0.75).
    The cause is the scenario: after warm-up 4,882 foragers are in LEAVE and 1,429 in UNLOAD on the nest layer
    (living: none and 827 in a one-chamber nest), because the carved entrance is up to 500 cm from the rooms.
    Each steers along an EXIT or STORE field every second tick.
    Tried and not kept: `walkerSteerCadenceTicks` 3 (-0.4 ms, moves hashes of M2 scenarios and risks the F12
    gate that stands at 18/20). Options for the rest: a per-cell next-step table per field, rebuilt in the
    topology commit (about -0.5 ms, larger change); a separate, coarser cadence for LEAVE and UNLOAD only
    (-0.3 ms); a bench scene with a shorter entry path (changes the scenario, an owner decision); or the WASM
    decision.

## Addendum 2026-12-21: the animal store is planned (ADR-015)

ADR-015 §1 builds the second store that §1 above planned for M3: a `ColumnStore` with the registry
`ANIMAL_COLUMNS` (`storeId 1`, capacity 64), first used by predators. Its commit runs right after
`ants.commit` in the `commit` phase. Animals never go far: they step every tick and ignore
`focus`. Its hash and save section is ANIMALS (tag 14), registered only when a run has predators
on. The ant registry and `SIM_ENTITY_LAYOUT_VERSION` (3) do not change.
