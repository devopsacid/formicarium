# ADR-014: Nest detail data (tasks, departments, room occupancy)

- Status: Accepted (2026-12-13, architect, lane `adr-014`)
- Date: 2026-12-13
- Owner request (2026-12-13): "during simulation I want to see more detailed view of nest, type of
  work, different occupancies of ants, departments in nest etc."
- Scope: the **data contract** only. The UX is `docs/design/nest-detail-view.md` (ui-designer,
  written in parallel); where it needs data this ADR does not list, it comes back here as an
  addendum.
- Sources (main `b6a8aa5`):
  - ADR-003, ADR-004 with addenda (protocol 6, snapshot layout 5, `canSave`, terrain and water
    messages), ADR-006 §4.1, §10, §11 and addenda, ADR-007 §6, ADR-008 §e.1, ADR-012 §5 (the
    golden consequence of a protocol bump), ADR-013 addendum 2026-12-13 (nests never cut for
    speed; JS lanes M3-SPEED-C/-D/-E).
  - Code: `packages/protocol/src/{versions,visual,soil,aggregates-v2,aggregates-v3,world-objects,inspect,input-log,save-format}.ts`;
    `packages/sim/src/{tasks,allocation,colony,aggregates,rooms,climate,stores,store,nurse,undertaker}.ts`;
    `packages/app/src/worker/{sim-host,real-backend,nest-stream}.ts`;
    `packages/ui/src/panel/{colony-store,colony-format}.ts`; `packages/ui/src/i18n/en.ts`.
  - Running lanes (worktrees on 2026-12-13): `lane/m3-speed-c` (`undertaker.ts`),
    `lane/m3-speed-d` (`ants.ts`), `lane/m3-speed-e` (`nurse.ts`, `dig.ts`),
    `lane/nest-detail-ux` (design doc).

---

## Summary of decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Per-ant task in the snapshot | **Already there.** The `visual` byte's worker nibble is a function of the task (§1). No snapshot layout bump. Protocol adds `taskOfVisual()`; wire codes are the existing `TaskId` 0..8 |
| 2 | Room department | **Department = the room's dominant tag** (`RoomWord.TAG`, a `ZoneKind`, already in `soil`), refined by the existing `RoomFlag` bits and live occupancy. New per room: a **tag mask** (every tag present in the room), in the occupancy row. No new enum, no sim change |
| 3 | Occupancy per room | New worker message **`occupancy`**, computed in the worker outside `sim.step`, for the subscribed nest only, at the 4 Hz status rate, sent only when it changed. 24 Int32 words per row; at most 6,272 bytes |
| 4 | Task time series | Not held anywhere today. A **client-side ring buffer** samples aggregates `TASK_COUNT` once per game hour (300 ticks); not saved |
| 5 | Save, replay, golden | No sim state, no save section, no hash moves. The protocol bump rewrites the four golden fixtures **format-only, hashes unchanged** (ADR-012 §5 precedent) |
| 6 | Versions | `PROTOCOL_VERSION` 6 → **7**. Snapshot layout 5, input log 5, entity layout 3, save format 1, world objects 4, soil format 1: unchanged |
| 7 | Tick cost | **0 in `sim.step`** (nothing is added to the tick path). Worker cost ≈ 0.05 to 0.1 ms per status round with the nest view open (§7) |
| 8 | Lanes | Client lanes only (O1 protocol+worker, O2 client data, O3 UI/render). **No sim lane**, so no conflict with M3-SPEED-C/-D/-E |

---

## 1. Per-ant task

### 1.1 Context

The snapshot `visual` byte (ADR-004 §3, layout 5) is `kindCode << 4 | detail`. For a living
worker the detail comes from the task handler's `visual(i)` (`TaskRegistry.visualCode`,
`packages/sim/src/tasks.ts`), written in the worker's publish (`real-backend.ts`
`writeSnapshot`), not in the tick. The registered living handlers on main are:

| Handler (file) | `TaskId` | Details it writes (`WorkerVisual`) |
| --- | --- | --- |
| idle (`idle.ts`) | 0 IDLE | 0 IDLE |
| forage (`ants.ts`) | 1 FORAGE | 1 FORAGE_OUTBOUND, 2 CARRYING_SUGAR, 3 CARRYING_PREY, 4 RETURNING_EMPTY |
| nurse (`nurse.ts`) | 2 NURSE | 5 NURSE, 6 NURSE_WITH_PORTION |
| undertaker (`undertaker.ts`) | 3 UNDERTAKE | 7 UNDERTAKER, 8 UNDERTAKER_WITH_CORPSE |
| dig (`dig.ts`) | 5 DIG | 10 DIG |

GUARD, STORE and SCOUT have task ids (ADR-008 §e.1) but no handler. FIGHT is task id 8 in the
protocol (`aggregates-v2.ts`) and lane 7 in `allocation.ts`; in war scenarios it shows as
`EntityFlag.FIGHTING` (layout 5). The war slice runs in the toy id space (`war/tasks.ts`), which
never meets the living one in a run.

### 1.2 Options

- **A. Derive from `visual`** (chosen): every detail value maps to exactly one task. Zero bytes,
  zero cost, no bump.
- B. A u8 `task` entity column (`ENTITY_BYTES` 19, snapshot layout 6): exact for future tasks,
  but 1 byte × capacity per publish, new fixtures, and nothing it adds today.
- C. A sampled side channel (task per slot at 4 Hz): a second copy of data the slot already has,
  and it would lag the positions.

### 1.3 Decision

Protocol gets a pure helper in `visual.ts` and a 256-entry table built once at module load:

```ts
/** Task of an entity from its snapshot bytes: a TaskId 0..8, or TASK_NONE for non-workers. */
export const TASK_NONE = 255;
export function taskOfVisual(visual: number, flags: number): number;
```

| Input | Task |
| --- | --- |
| `flags & EntityFlag.FIGHTING` on a worker | 8 FIGHT |
| worker detail 0 IDLE, 11 TROPHALLAXIS, 12 CALLOW | 0 IDLE |
| worker detail 1, 2, 3, 4, 13 (carrying seed) | 1 FORAGE |
| worker detail 5, 6 | 2 NURSE |
| worker detail 7, 8 | 3 UNDERTAKE |
| worker detail 9 GUARD | 4 GUARD |
| worker detail 10 DIG | 5 DIG |
| worker detail 14 PROCESSING | 6 STORE |
| worker detail 15 RELOCATING | 0 IDLE (emigration is not a task; ADR-009) |
| queen, egg, larva, pupa, corpse, male, gyne | `TASK_NONE` |

**Wire codes** are the protocol `TaskId` of `aggregates-v2.ts`, fixed forever: 0 IDLE, 1 FORAGE,
2 NURSE, 3 UNDERTAKE, 4 GUARD, 5 DIG, 6 STORE, 7 SCOUT, 8 FIGHT. The UI labels exist
(`colony.task.0..7` in `en.ts`/`sk.ts`); O3 adds `colony.task.8`.

Not tasks, and not invented here: "queen attendant" is a nurse feeding the queen (§3.3 counts it
per room); "reserve" or "resting" is IDLE with `IdleState` REST (§3.3 splits IDLE). Neither is in
the per-ant byte; the single-ant inspector already has `TASK` and `TASK_STATE` (`inspect.ts`).

**Guard test (O1):** over `m2-nest` for 1,200 ticks, every live living worker satisfies
`taskOfVisual(visualCode(i), flags) === task[i]` (FIGHT aside). It fails the day a handler writes
a detail that maps to another task.

**Trigger for option B:** the worker nibble is full (ADR-004 addendum 2026-11-29). When a STORE,
SCOUT or GUARD handler lands in the living colony and needs its own detail, that lane adds the
u8 `task` column (snapshot layout 6) instead of reusing a detail; this ADR gets the addendum.

---

## 2. Room departments

### 2.1 What a room is in sim terms today

| Sim fact | Where | Already on the wire |
| --- | --- | --- |
| Tag per air cell (`ZoneKind` 0..11), painted by `blueprint` or by rule | mark plane bits 7..4 (ADR-006 §4.1) | yes, `soil` chunks |
| Dominant tag of a room (most cells; ties to the lowest, so 0 first) | `RoomMap.dominantTag` | yes, `RoomWord.TAG` |
| Cells per tag in a room | `RoomMap.tagCount` | **no** |
| Preferred brood and pupa room, flooded, unstable ceiling | `ClimateSystem.roomFlags` (`climate.ts`), 50-tick cadence | yes, `RoomWord.FLAGS` |
| Queen position | entity columns | yes, snapshot (not per room) |
| Food stores | `NestTable.storeSugar/storePrey` **per nest, not per room** (`stores.ts`); seed per nest row | yes, aggregates per-nest rows 256..447 |
| Refuse | surface midden (`undertaker.ts` TO_MIDDEN; MIDDEN tag reserved underground, ADR-006 §4.1); corpses in rooms are death-cue corpses | aggregates `CORPSES_*`; per room **no** |
| Digging front | DIG_MARK bits in the mark plane; `DIG_MARKED_CELLS` aggregate | yes, `soil` chunks |

### 2.2 Decision

- **Department = `RoomWord.TAG`** (the dominant `ZoneKind`). It is the sim's own notion: brood
  placement, stores, the queen room and the undertaker's search all key on tags. It is stable:
  it changes only at a tag or topology commit. No new department enum: `ZoneKind` ids are fixed
  forever and have UI labels (`nest.zone.*`).
- **Refinements the client shows** (all from existing words):
  - BROOD room with `PREFERRED_BROOD` = "active nursery"; with `PREFERRED_PUPA` (the fallback when
    no PUPA room qualifies, ADR-006 §10.3) = "also pupae";
  - `FLOODED`, `UNSTABLE_CEILING_MOIST` as warnings;
  - queen present = row `QUEENS > 0` (§3); the QUEEN-tagged room without her = "queen away".
- **New: `TAG_MASK`** per room in the occupancy row (bit `t` set when `tagCount(row, room, t) > 0`).
  Reason: `dominantTag` hides a small tagged area inside a larger general room, where the sim
  still uses those cells. The client lists "also: store, brood".
- **Observed use** (a GENERAL room full of brood) is a client-side label from the occupancy
  counts, marked as observed in the UI. This ADR does not fix a threshold; the design doc does.
- **Food per room is not reported.** The sim has no per-room store; the UI shows the nest store
  (per-nest aggregate row) on the nest's STORE/GRANARY rooms as one total, never split by room.

No sim behaviour, no hashed state: `RoomMap` is derived and unhashed (ADR-006 §10.1).

---

## 3. Occupancy per room

### 3.1 Where it is computed

Options: (a) in the sim census (`colony.ts`, every 10 ticks): census is hashed `ColonyBook`
state, so new keys move every hash, and it adds tick work; (b) **in the worker, outside
`sim.step`** (chosen), read-only over the sim columns and `RoomMap`, like `NestStream` already
reads rooms and climate; (c) on the main thread from the snapshot: the client has no room id
plane (only bounding boxes), so it cannot place ants in non-rectangular rooms.

The worker computes it in `postStatus` right after `postSoil(false)` (`sim-host.ts`), so room ids
in `occupancy` always match the room table of the `soil` message posted just before (no tick runs
between them; `postMessage` keeps order). It runs only while a nest is subscribed
(`soilSubscribe`, `soilNest !== SOIL_NO_NEST`) and only for that nest row. No new `ToWorker`
message.

### 3.2 Message

`FromWorker` gains `{ type: 'occupancy'; tick: number; buffer: ArrayBuffer }` (transferred).
Sent on `soilSubscribe` (always) and then at the status rate **only when the bytes differ from
the last send** for that row. Codec `packages/protocol/src/occupancy.ts`.

```
Int32 header (8 words): [format 1, nestRow, layer, rowCount, rowWords 24, colony, 0, 0]
rows:                   rowCount × 24 Int32 words
```

- Row 0 is **"not in a listed room"**: tunnels, headroom and rooms past `MAX_ROOMS_PER_NEST`
  (room id 0). Rows 1.. follow the `soil` room list order (ids ascending, rooms with cells).
- `colony` is the nest's colony (`nests.colony[row]`). Adults of another colony count only in
  `FOREIGN`.
- `rowCount` ≤ 65; bytes = 32 + 96 × rowCount, **at most 6,272**; a nest with 10 rooms is 1,088 bytes.
- The reader validates format, `rowWords`, `rowCount ≤ 65` and the byte length, and refuses
  otherwise, like `readSoil`.

### 3.3 Row words (`OccWord`)

| Word | Name | Count of entities on the nest's layer whose cell (`pos >> 8`) is in this room |
| --- | --- | --- |
| 0 | `ROOM_ID` | room id (0 for row 0) |
| 1 | `CELLS` | room cells (the client drops a row whose cells differ from its room table) |
| 2..10 | `TASK_FIRST..TASK_LAST` | live own-colony workers by `TaskId` 0..8 (sim column `task`; FIGHT stays 0 in living runs) |
| 11 | `IDLE_REST` | of word 2: `IdleState.REST` |
| 12 | `IDLE_MILL` | of word 2: `IdleState.MILL` |
| 13 | `IDLE_FEED` | of word 2: `IdleState.FEED` (drinking from the store) |
| 14 | `CARRYING_FOOD` | workers with `carriedType` sugar, prey, portion or seed |
| 15 | `QUEENS` | live queens |
| 16 | `ALATES` | males and gynes |
| 17 | `EGGS` | brood stage 0 |
| 18 | `LARVAE` | brood stage 1 |
| 19 | `PUPAE` | brood stage 2 |
| 20 | `BROOD_CARRIED` | brood with `Flag.CARRIED` (counted where its carrier is) |
| 21 | `CORPSES` | `Kind.CORPSE` |
| 22 | `QUEEN_ATTENDANTS` | NURSE workers whose `taskTarget` resolves to a live queen (id → slot with `ENTITY_INDEX_BITS`, generation checked) |
| 23 | `TAG_MASK` | §2.2 |

All counts are instantaneous, never deltas (ADR-004 §6), so a skipped send loses nothing. Row
sums are an exact census of the nest layer at `tick`; they can differ from the per-nest aggregate
`WORKERS_INSIDE`, which is the census of the last 10-tick window.

Implementation rules for O1: one pass over `[0, hwm)` reading `flags`, `layer`, `colony`, `kind`,
`task`, `taskState`, `broodStage`, `carriedType`, `taskTarget`, `posX`, `posY`; the room id via
`RoomMap.roomAt(row, x >> 8, y >> 8)`; counters in one preallocated `Int32Array(65 × 24)`. Only
the outgoing buffer is allocated (as `soil` does). Sim constants come from `@formicarium/sim`
exports (`Kind`, `Flag`, `TaskId`, `IdleState`, `Carried`, `ENTITY_INDEX_BITS`); if O1 needs an
unexported constant it mirrors it with a comment, as `nest-stream.ts` does for the flow-field ids.
It never calls a sim method that mutates (`clearDirty` stays with `NestStream.read`).

---

## 4. Colony task time series

The aggregates hold only the current `TASK_COUNT` (words of `Agg.TASK_COUNT_FIRST..LAST`, 8 task
ids 0..7, panel colony), refreshed by the census every 10 ticks; `ageBands` and `ageDecile` are
also current values. **No history exists** in the sim, the worker or the client
(`colony-store.ts` keeps the latest panel only).

Decision: **`TaskHistory`, a client-side ring buffer** in `packages/app/src/client/` (main thread,
no sim import).

- Sample on the first aggregates with `tick ≥ nextSample`, then `nextSample += 300` (one game
  hour: 7,200 ticks per day / 24, ADR-001). At 10× a status round spans 25 ticks, so no hour is
  missed; the stored tick is the real one.
- Each sample: tick, `TASK_COUNT[0..7]`, eggs, larvae, pupae (12 Int32). Capacity 672 samples (one
  28-day year): 32 KB.
- Cleared on a new run and on load. **Not saved:** a save holds sim state only (ADR-007), and a
  save section for UI history would change the save format for a chart. After a load the chart
  starts empty; the design doc says how that reads.
- Rejected: history in the sim (hashed state, moves every hash); in the worker (same loss on
  load, plus a message).

---

## 5. Save, replay and golden impact

- **Sim state:** none added. Occupancy, tag mask and history are derived outside `sim.step`.
  `sim.hash()` cannot move. O1 proves it: run `m2-nest` seed 7 for 1,200 ticks twice, once with an
  occupancy pass and encode after every tick, once without; the hashes at every checkpoint and
  the final hash are equal.
- **Save body:** unchanged; `SAVE_FORMAT_VERSION` stays 1.
- **Protocol bump consequence** (as ADR-012 §5 for protocol 6): FLG1 and save headers carry
  `PROTOCOL_VERSION`, and readers require equality (`readInputLog`; `checkSaveHeader`). So O1
  rewrites `packages/tools/fixtures/golden/{trail-toy.flg,env-garden.flg,war-duel.flg,m2-nest.fmsave}`
  as **format-only** changes. The sidecars (`*.flg.json`, `m2-nest.fmsave.json`) hold no
  protocol field, so they stay **byte-identical**; `git diff --stat` on them is empty, and the
  lane reports that. Saves from protocol 6 builds are refused as
  `version`.
- **Player saves:** production runs `f8865cb`, **protocol 5** (deploy of 2026-12-09). Main is
  already protocol 6 and undeployed, so the next deploy refuses today's player saves anyway. If
  O1 merges **before the next production deploy**, protocol 7 costs players nothing extra. If a
  protocol 6 build is deployed first, the bump costs one more save break; that is the owner item
  below.

---

## 6. Versions

| Constant | Old | New | Why |
| --- | --- | --- | --- |
| `PROTOCOL_VERSION` | 6 | **7** | `occupancy` message |
| `SNAPSHOT_LAYOUT_VERSION` | 5 | 5 | no slot byte changes (§1 uses existing bytes) |
| `INPUT_LOG_VERSION` | 5 | 5 | no record; header bytes unchanged, only the protocol word's value |
| `ENTITY_LAYOUT_VERSION` | 3 | 3 | |
| `SAVE_FORMAT_VERSION` | 1 | 1 | |
| `WORLD_OBJECTS_FORMAT` | 4 | 4 | |
| `SOIL_FORMAT` | 1 | 1 | the tag mask travels in `occupancy`, not in the room record |
| `OCCUPANCY_FORMAT` | — | 1 | new |

Considered: an additive message behind an optional `ready.occupancy` flag without a bump
(precedent: `canSave`, ADR-004 addendum 2026-12-02). Rejected: a new message type is a protocol
change under ADR-004 and the project rule, and with production on protocol 5 the bump is free if
it lands before the next deploy.

---

## 7. Cost

- **Tick path: 0 ms.** Nothing is added to `sim.step`, the census or any phase; `pnpm bench`,
  `bench-20k-nest` and the CI 25 ms gate measure exactly the same code. The allocation probe
  (tick path) is unaffected.
- **Worker, outside the tick:** one linear pass over the slots, only while a nest is subscribed,
  4 times per wall second. Microbenchmark (Node, synthetic columns of the same types, room lookup
  in a `Uint16Array` plane, 24 counters per row; `~/.tmp` script, load average 6.3 to 6.7, so
  pessimistic): **37 µs at 8,192 slots, 108 µs at 24,000, 187 µs at 65,536** per pass. At
  `bench-20k-nest` size that is about 0.1 ms per status round, ≤ 0.45 ms per wall second: about
  0.3 % of the worker's time at 1× (10 ticks of about 13.8 ms) and under one tick lost per 25 s at
  10×. Encode and `postMessage` of ≤ 6 KB add a few µs.
- **Main thread:** `taskOfVisual` is one table load per drawn ant; `TaskHistory` one 48-byte
  copy per game hour.
- O1 measures the real pass on a `bench-20k-nest` state (X1 rule: quiet host, three runs, median,
  load quoted) and records it in its addendum. Above 0.5 ms per pass, O1 lowers the occupancy
  cadence to 2 Hz (every second status round); no other cut.

---

## 8. Lane plan

All lanes are client lanes (they own `protocol`, `app`, `render`, `render3d`, `ui`, `e2e`). **No sim
lane and no edit in `packages/sim`, `packages/data` or `packages/tools/src`**, so nothing waits for
M3-SPEED-C (`undertaker.ts`), -D (`ants.ts`) or -E (`nurse.ts`, `dig.ts`). O1 reads those files'
semantics (task states, `taskTarget`) and never edits them; the speed lanes are hash-neutral by
rule, so the meanings O1 reads do not change.

| Lane | Agent | Owns | Depends on | Content | Gates |
| --- | --- | --- | --- | --- | --- |
| **O1** `nest-occ-proto` | frontend-dev | `packages/protocol` (`occupancy.ts`, `visual.ts`, `messages.ts`, `versions.ts`, index), `packages/app/src/worker/` (new `occupancy-stream.ts`, `sim-host.ts`, `real-backend.ts`, stubs), `packages/tools/fixtures/golden/*` (rewrite only) | this ADR | §1.3 helper and table, §3 codec and worker pass, `occupancy` posting, stub backends emit a fixed occupancy for e2e, protocol 7, golden fixtures rewritten format-only; addenda to this ADR and ADR-004 | `pnpm check`; `pnpm e2e`; golden replay Node + 3 browsers with unchanged hashes; §5 hash-equality test; §1.3 guard test; occupancy row sums equal a direct count at the same tick; reader rejects bad format, row words, row count, length; the §7 measurement |
| **O2** `nest-occ-client` | frontend-dev | `packages/app/src/client/` (`sim-client.onOccupancy`, `TaskHistory`, occupancy store) | O1 merged | decode, keep the latest occupancy per subscribed nest, drop stale rows (§3.3 `CELLS`), `TaskHistory` (§4) | `pnpm check`; unit tests for sampling at 1× and 10× tick steps, clear on load, stale-row drop |
| **O3** `nest-detail-ui` | frontend-dev (+ ui-designer review, mobile-designer for phone) | `packages/ui`, `packages/render`, `packages/render3d`, `packages/app` wiring, `e2e` | O2 merged and `docs/design/nest-detail-view.md` merged | per the design doc: department labels, occupancy per room, task colours/filter via `taskOfVisual`, chart from `TaskHistory`; en + sk keys (incl. `colony.task.8`) with the `sk.ts` glossary | `pnpm check`; `pnpm e2e`; tester-ui in Chromium and WebKit (Firefox has no WebGL here), light/dark, phone |

Order: O1 → O2 → O3, each rebased on main, ff-merged, pushed, worktree removed. O1 may start
now, in parallel with the speed lanes; it must merge **before the next production deploy** (§5).
O2 can be folded into O3 if the design doc is late. Reviews before a deploy: code-reviewer (O1,
O3), tester (O1's hash and guard tests), tester-ui (O3).

---

## 9. Consequences and risks

- **Visual nibble ambiguity in future** (§1.3): guarded by the test; the u8 `task` column is the
  planned exit.
- **Row id drift:** rooms rebuild at topology commits. `occupancy` follows `soil` in the same
  status round, and the `CELLS` word lets the client drop a stale row for at most 250 ms.
- **No room id plane on the client:** the client cannot tell which room an individual ant is in
  (only bounding boxes). If the design needs per-ant room highlight, a later `soil` format 2 can
  carry the u16 room id plane per chunk (64 × 64 × 2 bytes per chunk); not part of this ADR.
- **Queen attendants** depend on the nurse's `taskTarget` meaning (entity id of brood or queen,
  `nurse.ts`); O1's test pins it on `m2-nest`. If M3-SPEED-E changes nothing observable (its rule),
  the count stays right.
- **Owner item:** if a protocol 6 build reaches production before O1 merges, the protocol 7 bump
  refuses saves a second time. Recommendation: land O1 first or hold the deploy.

## Addendum 2026-12-13: O1 as built (lane `nest-occ-proto`)

- **Versions.** `PROTOCOL_VERSION` 7; snapshot layout 5, input log 5, entity layout 3, save
  format 1, world objects 4, soil format 1 unchanged; `OCCUPANCY_FORMAT` 1.
- **§5 and §6 are superseded for saves and golden fixtures.** Production runs protocol 6
  (da6b154, deployed 2026-12-12), so protocol 6 saves are valid and are not refused: saves and
  input logs accept `COMPATIBLE_PROTOCOLS = [6, 7]`, the `ready` handshake stays strict. See the
  ADR-007 and ADR-004 addenda of this date. Golden fixtures: the three `.flg` logs were rewritten
  format-only (2 header bytes each) because their tests regenerate the log byte for byte; the
  sidecars and the golden save `m2-nest.fmsave` (a protocol 6 file, now the compatibility
  fixture) are unchanged. The `fixtures/*/manifest.json` files of `packages/protocol` carry the
  protocol number and were regenerated.
- **Code.** `taskOfVisual`/`TASK_NONE` (`visual.ts`, a 256-entry table); `occupancy.ts` (codec,
  reader refuses bad buffers); `occupancy-stream.ts` (one pass, outside `sim.step`, the room id
  read straight from the id plane exactly as `RoomMap.roomAt` does); `SimHost.postOccupancy`;
  `SimBackend.readOccupancy?`; the stub v4 backend sends a fixed occupancy on subscribe.
- **Deviations.** (1) Adults and brood of another colony are not counted at all; §3.3 has no
  `FOREIGN` word, so the sentence "count only in FOREIGN" had no target. Corpses are counted
  whatever their colony. (2) `m2-nest` is a founding run (0 ants, no nest until `nestSite`), so
  the hash-equality test gives it the `nestSite` intent at tick 20 and runs 1,200 ticks; the task
  guard runs on `m2-nest`, `m1-colony` and `bench-20k-nest`, and the room-total test on
  `bench-20k-nest` (13 rows, 19,544 workers in rooms), where there is something to count.
  (3) QUEEN_ATTENDANTS was 0 on `bench-20k-nest` at tick 600 (no nurse was feeding the queen), so
  the word is implemented as specified but not pinned by a non-zero test.
- **Cost (§7), measured.** One pass plus the change check and encode on a real `bench-20k-nest`
  state at tick 600 (45,741 live ants, hwm 45,741, 13 rows), Node 22, `tsx`, median of 200
  passes, three runs: **6.04, 6.01, 6.01 ms** at load average 8 to 16 on 8 cores (the host was
  shared with other agents; a bare loop over two columns of the same size took 0.65 ms, so the
  host ran about 3 times slower than the §7 microbenchmark). That is above 0.5 ms per pass, so the
  §7 rule applies: **the cadence is 2 Hz** (every second status round, `OCCUPANCY_EVERY` in
  `sim-host.ts`; subscribe still answers at once). At 2 Hz the pass costs about 12 ms per wall
  second at this size, 1.2 % of the worker. The estimate in §7 (0.1 ms) was low by a factor of
  about 50, mostly because it assumed 24,000 slots, not 45,741, and a lighter loop body. No other
  cut was made. Inlining `roomAt` changed nothing measurable (5.8 against 6.0 ms).

## Addendum 2026-12-13 (occ-speed): the occupancy pass, 3.3 times faster

- **Profile** (`node --cpu-prof`, `bench-20k-nest` tick 600, 44,865 of 45,741 live ants in the
  nest layer): all of the pass was the per-ant loop in `#count` (about 10 ms under load 12); the
  change check and the encode are 1.6 K words and a 1.6 KB buffer, unmeasurable. The loop read
  every column through `k.x` (a property load per access), called a private `#bump` per counter,
  looked the room up in two steps, and tested the four food types by comparison.
- **Change** (`occupancy-stream.ts` only; no sim, protocol or data change, so no accessor was
  added and all hashes are unchanged): columns and constants hoisted into locals; the layer test
  first; the cell bounds test as one unsigned compare per axis; the counters bumped inline; the
  food flag from a 256-byte table; brood, then workers, then the rare kinds; the queen-attendant
  check moved out of the loop (`#attendsQueen`, NURSE only). A per-pass row plane (cell to row)
  was tried and dropped: sweeping 102,400 cells costs 0.4 ms, more than it saves on 45 K ants,
  and the sim exposes no room-map revision to cache it on. Output is byte-identical:
  `occupancy-stream.test.ts` compares every word of every row with a plain `roomAt` reference on
  `bench-20k-nest` (ticks 300, 600) and `m1-colony` (ticks 300, 900), next to the existing
  hash-equality, task-guard and direct-count tests. No allocation per pass.
- **Measured** (same process and state, old and new class interleaved ABBA, 150 passes each,
  median; `bench-20k-nest` tick 600, load average 3.7 to 5.0 on 8 cores, shared host): count plus
  change check **5.2 to 6.0 ms before, 1.65 ms after**; with encode (forced send) 6.3 against
  1.64 ms. This does not reach the 0.5 ms budget: a bare two-column loop (layer and flags only)
  over the same 45,741 slots takes 0.32 ms on this host, and the position, room and kind reads
  with counter writes put the floor of the full pass near 1.2 ms. `OCCUPANCY_EVERY` stays 2
  (about 3.3 ms per wall second, 0.3 % of the worker); 4 Hz needs a pass under 0.5 ms.
- **Open:** a pass under 0.5 ms needs incremental counts (a dirty list or per-room membership
  maintained by the sim), which touches the tick path and is not worth it at this cost.
