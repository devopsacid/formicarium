# ADR-004: Sim-render bridge, intents and input log

- Status: Accepted
- Date: 2026-11-28
- Governs: `packages/protocol`, M0.3 intent queue and input log, M0.8 worker bridge, M0.9
  renderer reads, M0.10 brush and time bar; the server (2.0) reuses intents and log
- Sources: `docs/spec.md` §11 time bar and tools, §12 threads and loop, §13 tick order step 11;
  `docs/implementation-plan.md` §3 items 4, 5 and 7, §5 core rules, §7, §8; ADR-001 to ADR-003

## Context

The sim runs in a dedicated Worker; the renderer reads state and never writes it; intents are
the only path in (spec §12). The renderer interpolates between the last two ticks; the fallback
without `SharedArrayBuffer` must be built and tested in M0 (plan §3 item 4). Panels read
per-tick aggregates, never scan entities (plan §3 item 5).

## Decision

### 1. Threads and ownership

- Worker (`packages/app/src/worker.ts`): owns the sim, paces ticks with the wall clock (allowed
  here, banned in `sim`), stamps intents, records the input log, writes snapshots, encodes
  field chunks. Publishing is read-only: skipping a publish never changes sim state.
- Main thread: renderer and UI. It reads snapshots and sends messages; it never imports `sim`.
- All types and layout constants live in `packages/protocol`: `PROTOCOL_VERSION = 1`,
  `SNAPSHOT_LAYOUT_VERSION = 1`, `INPUT_LOG_VERSION = 1`. A mismatch at `ready` is a fatal error.

### 2. Messages

```ts
type ToWorker =
  | { type: 'init'; protocolVersion: 1; seed: number; scenario: string; data: ArrayBuffer;
      capacity: number; bridge: 'shared'; sab: SharedArrayBuffer }
  | { type: 'init'; protocolVersion: 1; seed: number; scenario: string; data: ArrayBuffer;
      capacity: number; bridge: 'copy' }
  | { type: 'intent'; intent: IntentPayload }               // unstamped; worker stamps
  | { type: 'overlay'; colony: number; types: PheromoneType[] } // field types to stream; not sim state
  | { type: 'returnBuffer'; buffer: ArrayBuffer }           // copy mode, transferred back
  | { type: 'step'; ticks: number }                         // debug, only while paused
  | { type: 'exportLog' };

type FromWorker =
  | { type: 'ready'; protocolVersion: 1; snapshotLayoutVersion: 1; entityLayoutVersion: 1;
      capacity: number; bridge: 'shared' | 'copy' }
  | { type: 'snapshot'; tick: number; buffer: ArrayBuffer } // copy mode only; this is the notify
  | { type: 'fields'; tick: number; buffer: ArrayBuffer }   // §5
  | { type: 'intentAck'; seq: number; tick: number; kind: IntentPayload['kind'] }
  | { type: 'status'; tick: number; speed: SpeedLevel; paused: boolean; lagTicks: number; tickMsAvg: number } // 4 Hz
  | { type: 'log'; buffer: ArrayBuffer }
  | { type: 'error'; code: string; message: string };
```

Mode choice on the main thread: `shared` if `crossOriginIsolated === true` and
`typeof SharedArrayBuffer === 'function'`, unless the URL has `?bridge=copy` (used by e2e to
test the fallback in every browser). The main thread allocates the SAB with
`snapshotByteLength(capacity)` from `protocol`.

### 3. Snapshot buffer layout (version 1)

Control block, `Int32Array` of 16 words at byte 0:

| Word | Name | Content |
| --- | --- | --- |
| 0 | `MAGIC` | `0x464e5350` |
| 1 | `LAYOUT_VERSION` | 1 |
| 2 | `SLOT_COUNT` | 5 |
| 3 | `SLOT_BYTES` | bytes per slot (multiple of 64) |
| 4 | `CAPACITY` | entity capacity C |
| 5 | `PAIR` (atomic) | bits 0–3 latest slot, bits 4–7 previous slot (15 = none), bits 8–31 publish sequence |
| 6 | `HELD` (atomic) | bitmask of slots the reader holds |
| 7 | `WRITER_STATE` | 0 running, 1 paused (informational) |
| 8–15 | reserved | 0 |

Slot s starts at byte `64 + s * SLOT_BYTES`. The same slot layout is the payload of a copy-mode
`snapshot` buffer (offset 0, no control block).

| Offset | Content |
| --- | --- |
| 0 | header, `Uint32[16]`: 0 tick, 1 hwm, 2 live count, 3 flags (bit0 reduced detail, bit1 paused), 4 speed level (written by the bridge), 5 `tick % TICKS_PER_DAY`, 6–15 reserved |
| 64 | aggregates, 256 words (§6) |
| 1088 | `posX` Int32[C], `posY` Int32[C], `heading` Uint16[C], `gen` Uint16[C], `layer` Uint8[C], `flags` Uint8[C] (bit0 alive, bit1 carrying, bit2 far), `colony` Uint8[C], `visual` Uint8[C] (task id) |

16 bytes per entity; `SLOT_BYTES = ceil64(1088 + 16·C)`, 0.5 MB per slot at C = 32,768. Only
`[0, hwm)` is meaningful.

### 4. Synchronisation (single writer = worker, single reader = main thread)

Five slots let the writer always find a free slot (latest + previous + held pair + one to
write), so it never blocks on the main thread. Two or three slots cannot give the reader two
consecutive ticks while the writer keeps writing.

```ts
// Writer, once per publish
const p = Atomics.load(ctl, PAIR), latest = p & 15, prev = (p >> 4) & 15;
const busy = Atomics.load(ctl, HELD) | (1 << latest) | (prev === 15 ? 0 : 1 << prev);
const s = lowestZeroBit(busy);                       // exists because SLOT_COUNT = 5
writeSlot(s);                                        // plain stores
Atomics.store(ctl, PAIR, (((p >>> 8) + 1) & 0xffffff) << 8 | latest << 4 | s);

// Reader, once per animation frame
let p: number, bits: number;
for (;;) {
  p = Atomics.load(ctl, PAIR);
  bits = (1 << (p & 15)) | (((p >> 4) & 15) === 15 ? 0 : 1 << ((p >> 4) & 15));
  Atomics.or(ctl, HELD, bits);
  if (Atomics.load(ctl, PAIR) === p) break;           // acquired
  Atomics.and(ctl, HELD, ~bits);                      // writer moved on; retry
}
readSlots(p);                                         // copy positions into sprite buffers
Atomics.and(ctl, HELD, ~bits);
```

Why it cannot tear: `Atomics` operations are sequentially consistent. The writer can reuse a slot
named in `p` only after publishing a new `PAIR` and then loading `HELD`. Either the reader's `or`
comes before that load (the writer sees the hold and skips the slot) or after it, and then the
new `PAIR` is visible to the reader's re-check, which retries. The `Atomics.store` of `PAIR`
publishes the slot's plain stores to the reader.

**Interpolation.** When the reader sees a new sequence number, it records its own
`performance.now()` as the arrival time. `alpha = clamp((now − arrival) / (100 / speed), 0, 1)`.
Lerp between previous and latest for slots alive in both with equal `gen`; otherwise draw at
latest. Heading uses the shortest arc: `d = ((h1 − h0 + 32768) & 0xffff) − 32768`. The ticks in
the slot headers may differ by more than 1; the lerp is the same.

**Publish cadence.** The worker publishes the last tick of each loop batch (one batch per ~8 ms
iteration): every tick at 1×, about one in two at 10×.

### 5. Fallback, field chunks

- **Copy mode:** the worker keeps a pool of 4 `ArrayBuffer`s of `SLOT_BYTES`. Publish takes one,
  writes the slot layout and transfers it in `snapshot`. If the pool is empty, the publish is
  skipped and counted (aggregate 203). The main thread keeps the newest two and returns older
  ones with `returnBuffer`. The renderer reads both modes through one `SnapshotView` interface.
- **Field chunks** use one path in both modes (`fields` message, one transferred buffer):
  `Uint32 count`, then per entry `Uint32 keyLo, keyHi, op` (0 = data, 1 = removed), followed by
  4,096 bytes for `op = 0`. Byte = `min(255, round(255 · sqrt(min(v, vmax) / vmax)))`, with `v`
  the stored value times `k^(tick − lastUpdateTick)` and `vmax` the display scale per type from
  data. The encoder runs in the worker, outside `sim`, and may use any `Math`. Sent only for
  types in the last `overlay` message: chunks updated since last sent every 200 ms (at most 256
  per message, rest next round), all visible chunks every 2 s, freed chunks as `removed`. The
  per-key "last sent" map belongs to the bridge, not to sim state.

### 6. Aggregates (slot bytes 64–1087, 256 words)

Written by the sim in phase 11 (words 0–199) and by the bridge (200–255). Values are
instantaneous or cumulative, never per-tick deltas, so skipped publishes lose nothing.
Version 1: 0 ants alive, 1 ants carrying, 2 food delivered (cumulative), 3 food remaining, 4
active field chunks, 5 field deposits dropped at the chunk cap (cumulative), 6 spawns rejected
(cumulative), 7 pile count, 8–23 amount per pile, 24–26 last checkpoint hash A, hash B, tick;
200 last tick µs, 201 average tick µs, 202 lag ticks, 203 skipped publishes, 204 intents applied
(cumulative). All Int32 except where a later version declares Float32.

### 7. Intents (M0)

```ts
export const enum PheromoneType { FoodTrail = 0, Home = 1, Alarm = 2, Dig = 3, NoEntry = 4,
  BroodHunger = 5, Queen = 6, DeathCue = 7, Territory = 8 }       // ids fixed forever
export type IntentPayload =
  | { kind: 'brush'; pheromone: PheromoneType; colony: number; layer: number;
      strength: number;      // 1..255; deposit = strength / 255 · brushMaxDeposit[type] (data)
      radiusCells: number;   // 1..16 field cells (2 cm)
      points: Int32Array }   // x0, y0, x1, y1, … in pu, 1..256 points
  | { kind: 'speed'; level: SpeedLevel }   // worker pacing; sim state is only reducedDetail = (level === 10)
  | { kind: 'pause'; paused: boolean }     // logged for the timeline; no effect on sim state
  | { kind: 'focus'; layer: number; cx0: number; cy0: number; cx1: number; cy1: number }; // field-chunk rect, inclusive
export type Intent = IntentPayload & { tick: number; seq: number };
```

- **Stamping:** the worker sets `tick = sim.nextTick` (the next tick to run, also while paused)
  and `seq` = a run-wide uint32 counter, appends the intent to the log, and acks it. The sim
  applies every intent with `tick === current` in phase 1 in `seq` order. Intents with
  `tick < nextTick` are rejected. The main thread never stamps; replays and the 2.0 server
  supply stamped intents.
- The UI quantises everything before sending: points to pu (`Math.round(cm * 256)`), strength
  and radius to integers. One brush intent per animation frame of pointer movement. A `focus`
  intent goes out when the chunk-quantised viewport changes, at most twice per wall second; the
  worker drops a focus equal to the current one before stamping.
- **Brush apply (deterministic):** walk the polyline over field cells with integer DDA; every
  field cell within `radiusCells` (integer squared distance) of a visited cell gets the deposit
  once per intent (per-intent stamp array); flush evaporation first (ADR-002); clamp to the field
  maximum with `Math.min`. M0 brush types: `FoodTrail` and `NoEntry`.

### 8. Input log (binary, little-endian, append-only)

Header, 32 bytes: `u32 magic 0x31474c46` ("FLG1"), `u16 logVersion`, `u16 protocolVersion`,
`u32 seed`, `u32 dataHash` (murmur3_32, seed 0, over the data bundle bytes in sorted file-name
order), `u32 startTick`, `u32 startHashA`, `u32 startHashB` (both 0 for a new game),
`u16 entityLayoutVersion`, `u16 snapshotLayoutVersion`.

Records, 4-byte aligned: `u32 tick, u32 seq, u8 kind, u8 0, u16 payloadBytes`, payload, zero pad.

| Kind | Payload |
| --- | --- |
| 1 brush | `u8 pheromone, u8 colony, u8 layer, u8 strength, u8 radiusCells, u8 0, u16 n, i32 points[2n]` |
| 2 speed | `u8 level, u8[3] 0` |
| 3 pause | `u8 paused, u8[3] 0` |
| 4 focus | `u8 layer, u8[3] 0, i16 cx0, cy0, cx1, cy1` |
| 0x70 checkpoint | `u32 hashA, u32 hashB`: state after tick `tick`; `seq = 0` |
| 0x7f end | `u32 hashA, u32 hashB` of the final tick |

File order is the apply order: the intents for tick t, then the checkpoint for t (written every
100 ticks, ADR-002). A replay feeds intents at their ticks with no wall clock, compares every
checkpoint, and reports the first tick that diverges. The same file drives `tools replay`
(Node) and the e2e golden replay in Chromium, Firefox and WebKit.

## Consequences / open points

1. The plan says "double-buffered"; decided: 5 slots, because double buffering cannot give the
   renderer two ticks without blocking the worker. Memory cost: 2.5 MB at C = 32,768.
2. Decided: speed is a logged intent, because 10× changes the sim (ADR-003). Pause is logged
   only for the replay timeline.
3. Decided: the 10× far zone comes from logged `focus` intents (ADR-003, point 2).
4. Auto-slow on alarm (spec §11) is a UI decision that sends a `speed` intent; the sim never
   changes its own speed.
5. Panels (M1) need more aggregate words; 256 words is the v1 budget, and growth bumps
   `SNAPSHOT_LAYOUT_VERSION`. Recorded fixtures per version: `packages/protocol/fixtures/snapshot-v<N>/`
   (plan §8).
6. Logs are in-memory in the worker in M0; persistence with saves is ADR-007.

## Addendum 2026-11-28: as built

Checked against main `5436f27`. The original text above is not changed; where the two disagree,
this addendum wins. ADR-008 §i lists the M1 changes (protocol 3, snapshot layout 2, input log 3,
world objects format 2).

### §1 Threads, versions, headers

1. **Versions.**

   | Constant | Value | Change |
   | --- | --- | --- |
   | `PROTOCOL_VERSION` | 2 | added the `world`, `replay` and `replayResult` messages and `init.antCount` |
   | `SNAPSHOT_LAYOUT_VERSION` | 1 | |
   | `INPUT_LOG_VERSION` | 2 | |
   | `ENTITY_LAYOUT_VERSION` | 1 | mirrored in `packages/protocol/src/versions.ts` so that `ready` can report it without importing `sim` |

2. **Atomics.** The PAIR/HELD protocol lives in `packages/protocol/src/snapshot-bridge.ts`,
   exported as the subpath `@formicarium/protocol/bridge`. Layout maths stay in the pure
   `snapshot-layout.ts`, so `sim` never imports Atomics (ADR-002 §2).
3. **Headers.**
   - `packages/app/public/_headers` is the single source of truth for COOP/COEP, the strict CSP
     (`default-src 'self'`, no inline script or style, no `unsafe-eval`, `frame-ancestors
     'none'`), `Permissions-Policy`, `X-Content-Type-Options` and `Referrer-Policy`.
   - `vite preview` sends its `/*` block verbatim. `vite dev` sends it without the CSP, because
     HMR injects style tags and a socket. The shared parser is
     `packages/app/src/headers-file.ts`; the wiring is in `vite.config.ts`.
   - The headers go out on every response, **304 included**. WebKit refuses to start a
     revalidated worker without COEP (commit `6c7d2a1`).
   - The CSP has no relaxations. ADR-005 chose a dependency-free schema interpreter partly
     because of it (Ajv needs `new Function`).
4. **Stub backend.** The stub exists only in dev and e2e builds. It is loaded by a dynamic import
   behind `STUBS_ENABLED = import.meta.env.DEV || VITE_FM_E2E_STUB === '1'`
   (`packages/app/src/stubs-enabled.ts`). The production build folds the flag to `false` and
   drops the stub.
5. **Scenario table.** The main thread may not import `data`, so it keeps a copy of scenario id →
   capacity in `packages/app/src/client/scenario-table.ts`. The test
   `packages/app/src/worker/scenario-table.test.ts` checks the copy against the data package. New
   M1 scenarios must be added there (client lane, ADR-008 §l F1).

### §2 Messages (protocol 2)

- `init` has an optional `antCount` (undefined means the scenario's own count).
- `FromWorker` has `{ type: 'world'; tick; buffer }` (world objects, below).
- `ToWorker` has `{ type: 'replay'; log }`, which needs no `init`. It is answered by
  `{ type: 'replayResult'; result: ReplayReport }`, where `ReplayReport` carries `ok`,
  `checkpointsChecked`, `endTick`, `finalHash`, `elapsedMs`, `scenario`, `seed`, and the optional
  `divergedAtTick` and `error`.

**World objects message**, format 1 (`packages/protocol/src/world-objects.ts`):

- Int32 words: a header of 8 words `[format, widthPu, heightPu, entranceCount, pileCount,
  reserved × 3]`, then entrances as `x, y, layer, colony`, then piles as
  `x, y, layer, radiusPu, amount`.
- It is sent after `ready`, and again when its content changes (checked at the 4 Hz status rate).

### §3 Snapshot header

- Word 0 (`TICK`) is `sim.nextTick`: the next tick to run, which equals the number of ticks
  executed. It is not the last executed tick.
- Word 5 is `nextTick % TICKS_PER_DAY`.

### §4 Pacing

- `packages/app/src/worker/pacer.ts` clamps a wall-clock gap to `MAX_FRAME_MS = 250` (a stalled
  or background tab).
- The ticks the sim may owe are capped at `MAX_LAG_TICKS = 20`. Owed ticks above the cap are
  dropped and counted, so a slow tab slows down instead of spiralling.
- In copy mode, a publish that finds no free buffer is retried (commit `01e499d`). Aggregate 203
  still counts skips.

### §5 Field chunks

1. **Display scale.** Bytes use a **per-type display scale set in the worker**:
   `DISPLAY_MAX_UNITS = { foodTrail: 6, home: 3, noEntry: 6 }` in
   `packages/app/src/worker/real-backend.ts`. It does not come from the sim's `maxUnits` or from
   data.
   - The stream stays square-root encoded:
     `byte = min(255, round(255 · sqrt(min(v, vmax) / vmax)))`.
   - `v` is the stored value times `chunkDecayFactor(key, nextTick)`.
2. **Removed chunks are found by absence.** The streamer (`field-stream.ts`) remembers what it
   sent, and emits `op = 1 removed` for a sent key that no longer appears in `forEachFieldChunk`.
   `drainFreedChunks` only empties the sim's list.

### §6 Aggregates (layout 1 as built)

| Words | Writer | Content |
| --- | --- | --- |
| 0–26 | sim | as listed above; 24–26 come from `sim.lastCheckpoint` (tick −1 = none yet) |
| 27–199 | sim | written as 0 |
| 200–204 | bridge | as listed above |
| 205–216 | bridge | smoothed microseconds per tick phase (`PHASE_US_FIRST..LAST`, in the order of `PHASE_NAMES`; a test keeps it equal to `TICK_PHASES`) |

### §7 Intents

1. **`PheromoneType`** is a `const` object plus a type, not a `const enum`, so it works under
   isolated-module builds. The ids are unchanged.
2. **One validation path.** `validateIntent` (`packages/sim/src/validate-intent.ts`) is shared by
   the log reader (generic bounds: a 4,096 cm world, 8 colonies), the replay (scenario bounds) and
   the host.
3. **Rule: validate, then log, then apply** (`applyAndLogIntent` in
   `packages/sim/src/replay.ts`). An invalid or late intent changes neither the log nor the sim.
   - The worker validates **before stamping** and replies
     `{ type: 'error', code: 'bad_intent', message: '<kind>: <reason>' }`.
   - The real backend uses the sim's `applyAndLogIntent`.
4. **Tick failure.** A tick that throws halts the host: pacing stops, the run shows as paused,
   and exactly one `error` is posted (`sim-host.ts` `halt`).
5. **Brushes.** In M0, brushes with `layer ≠ 0` are ignored by `FieldSet.applyBrush`.

### §8 Input log, version 2

1. **Header.** The 32-byte prefix as specified, with `logVersion = 2`, then:

   | Offset | Field |
   | --- | --- |
   | @32 | `u32 capacity` |
   | @36 | `u32 antCount` |
   | @40 | `u16` scenario byte length n |
   | @42 | `u16 0` |
   | @44 | n ASCII bytes of the scenario id, zero-padded to 4 |

   Version 1 logs are no longer read.
2. **Records.** The record header is 12 bytes, as specified (commit `29f3e08` fixed the code to
   match).
3. **Strict reading** (`readInputLog`):
   - exactly one End record, and it comes last; data after it is an error;
   - checkpoints are implied by the end tick: one after every multiple of 100 ticks the run
     passed, in order, with none missing and none extra;
   - every intent is stamped at or before the end tick (an intent stamped at the end tick was queued for the next tick, which had not run: a log exported while paused; the replayer queues it and compares the hash before it applies);
   - end tick ≤ `MAX_END_TICK` = 10,000,000;
   - capacity is 1..262,144 and `antCount ≤ capacity`;
   - the protocol and entity layout versions must match the build;
   - every intent passes `validateIntent`;
   - replaying a log with `startTick ≠ 0` is refused until saves exist (ADR-007).
4. **`dataHash` as built.** It is `murmur3_32` (seed 0) over the ASCII text of
   `JSON.stringify({ tuning, scenarios })` of the validated data (`DATA_BUNDLE_BYTES`), not over
   the file bytes in sorted file-name order. `fm replay` and the worker replay refuse a mismatch.
   ADR-005 §8 replaces it with a per-run canonical hash in M1.
5. **Worker replay limits** (`packages/app/src/replay-limits.ts`):

   | Limit | Value |
   | --- | --- |
   | `MAX_REPLAY_BYTES` | 8 MiB |
   | `MAX_REPLAY_TICKS` | 200,000 |
   | `MAX_REPLAY_CAPACITY` | 32,768 |

   A `?replay=` URL must be a plain same-origin path, fetched with `credentials: 'omit'` and
   `redirect: 'error'`.

   M1 living scenarios use capacity 8,192 to 65,536, so ADR-008's 20,000-adult bench cannot be
   replayed in the browser under the 32,768 cap. The client lane should raise the cap to 65,536
   when it lands F1, or keep browser golden replays to `m1-colony`.

## Addendum 2026-11-29: protocol 4 as built (ADR-009 P0)

Checked against main `8f59abc`. The contract landed in `66c075e` (protocol) and `33832d0`
(callers); the client capacity cap in `8f59abc`. ADR-009 §8.1 is the design; this records what
the code holds, including where it differs. The text above is not changed.

### Versions (`packages/protocol/src/versions.ts`)

| Constant | Value | Note |
| --- | --- | --- |
| `PROTOCOL_VERSION` | 4 | `init.setup`, `nestSite` intent, `PolicyKey.EXPANSION`, world objects format 3, inspect 40 words |
| `SNAPSHOT_LAYOUT_VERSION` | 3 | aggregates 512 words, entity bytes 17 |
| `INPUT_LOG_VERSION` | 4 | setup kind and difficulty in the header, record kind 6 |
| `ENTITY_LAYOUT_VERSION` | 3 | reported in `ready` by the worker (`sim-host.ts`) |
| `SIM_ENTITY_LAYOUT_VERSION` (`packages/sim/src/layout-version.ts`) | **2** | the layout the sim really implements. It is the word in the state-hash header and the value written to and checked against the log header. So logs written today say entity layout 2, and the golden hash stayed `62dd5d6171510ed3` (the golden log was rewritten as FLG1 v4 only). The lane that lands the layout 3 columns sets it to 3 and re-pins the golden; ADR-006 §11 gives that job to M2-K |

### Messages and setup

- `GameSetup { biome, start, difficulty: 0 | 1 | 2 }`, ids `^[a-z0-9_.]+$` up to 120 characters,
  `setupId` = `<biome>/<start>` (`setup.ts`).
- `init` carries `scenario: string` and an optional `setup`. When `setup` is present,
  `scenario` is `""` (a P0 decision, so the field stays a string).
- **Not wired yet:** the worker ignores `init.setup`, and the sim has no composer
  (`composeScenario` is ADR-009 D1). Named scenarios are the only way to start a run.

### Intents and input log (FLG1 version 4)

| Item | As built |
| --- | --- |
| Header @42..43 | `u8 setupKind` (0 named scenario, 1 composed setup), `u8 difficulty`. @40 is still the id length and @44 the ASCII id (`<biome>/<start>` for kind 1) |
| `LogKind.NestSite` = 6 | payload 12 bytes `u8 colony, u8 0, u16 0, i32 x, i32 y` (surface pu); the reader throws on non-zero pad bytes (`nest-site.ts`) |
| `PolicyKey.EXPANSION` = 7 | range −100..100; its target is aggregate word 143 (P0 decision: the unused word between the target block 136–142 and the bias block 144–151) |
| Sim side | `validateIntent` (`packages/sim/src/validate-intent.ts`) has no `nestSite` case, so a `nestSite` intent is refused as "unknown intent kind". `EXPANSION` policy intents pass validation and are stored, with no effect. ADR-006 §8 gives `nestSite` its first use (the founding site) |

### Snapshot layout 3

- `AGGREGATE_WORDS` 512 (`AGGREGATE_BYTES` 2,048); `ENTITY_COLUMNS_OFFSET` = 2,112. Layout 2
  constants (`AGGREGATE_WORDS_V2` 256, `ENTITY_BYTES_V2` 16) stay for the frozen v2 fixtures.
- Words 0–199 keep their layout 2 meaning (sums over a colony's nests once there are several);
  160–189 are the seed, nest and caste words of ADR-009 §8.1; 200–216 bridge words unchanged.
- **Per-nest block** (`aggregates-v3.ts`): words 256–447, 16 rows × 12 words (`NEST_ROW_WORDS`):
  `LAYER` (0 = unused row), `FLAGS` (bit0 active, bit1 queen present, bit2 founding, bit3
  orphan), `WORKERS_INSIDE`, `QUEENS`, `BROOD`, `STORE_SUGAR_UG`, `STORE_PREY_UG`,
  `STORE_SEED_UG`, `TARGET_SUGAR_UG`, `TARGET_PREY_UG`, `TARGET_SEED_UG`, `CORPSES_CUE`. Rows
  are indexed by nest row, never packed. Words 448–511 are reserved (ADR-006 §10 takes them).
- **Entity bytes 17:** `posX`, `posY` (i32), `heading`, `gen` (u16), `layer`, `flags`,
  `colony`, `visual`, `size` (u8, body length in 0.1 mm). The sim writes `size` as 0 until a
  lane fills it.
- **Visual nibble is full for workers:** details 13 carrying seed, 14 processing, 15 relocating
  took the last three values. Any new worker detail needs a new entity byte (ADR-006 §10 adds
  one in layout 4). Queen detail 1 = walking.

### World objects format 3

`WORLD_OBJECTS_FORMAT` 3 (`world-objects.ts`): `MAX_NESTS` 16, `MAX_ENTRANCES` 16,
`MAX_FOOD_PILES` 64; piles are 8 words `x, y, layer, radiusPu, stockUg, storeKind, capUg, food`
(`storeKind` replaces `nutrient` with the same values); nest word 10 is `flags` (bit0 active,
bit1 mobile, reserved); zone kinds GRANARY 8, GARDEN 9 and WASTE 10 exist. Formats 2 and 1 are
still decoded. The sim's own `MAX_NESTS` is still `MAX_COLONIES` = 8 (`nest.ts`).

### Inspect

`INSPECT_WORDS` 40: `nest` and `sizeTenthMm` appended after the θ block (both 0 until the sim
writes them). The 38-word protocol 3 vector (`INSPECT_WORDS_V3`) is still decoded.

### Client capacity (`8f59abc`)

| Limit | Value | Where |
| --- | --- | --- |
| `MAX_CAPACITY` (live runs) | 65,536 | `packages/app/src/client/scenario-table.ts`; `bench-20k-living` is listed at 65,536 |
| `FALLBACK_CAPACITY` (unknown scenario) | 32,768 | same file |
| `DEFAULT_CAPACITY` (`SimClient` without a capacity) | 32,768 | `packages/app/src/client/sim-client.ts` |
| `MAX_REPLAY_CAPACITY` (worker replay of a `?replay=` log) | **32,768, unchanged** | `packages/app/src/replay-limits.ts` |

So the 20,000-adult living bench runs live in the browser but cannot be replayed there; browser
golden replays stay on scenarios of 32,768 slots or fewer (`trail-toy`, `m1-colony`). This
resolves the open point at the end of §8 above: live cap raised, replay cap kept.

## Addendum (2026-11-30, lane WAR-C1): snapshot layout 5 (ADR-011 section 5)

`SNAPSHOT_LAYOUT_VERSION` 4 → **5**. `PROTOCOL_VERSION` (5), `INPUT_LOG_VERSION` (5),
`ENTITY_LAYOUT_VERSION` (3) and `WORLD_OBJECTS_FORMAT` (4) are unchanged: there is no new message,
log record or entity column.

| Item | Layout 4 | Layout 5 |
| --- | --- | --- |
| `AGGREGATE_WORDS` / `AGGREGATE_BYTES` | 512 / 2,048 | **768 / 3,072** |
| `ENTITY_COLUMNS_OFFSET` | 2,112 | **3,136** (slot bytes = `ceil64(3136 + 18 × capacity)`; the entity columns keep their order and the 18 bytes) |
| `EntityFlag` | ALIVE 1, CARRYING 2, FAR 4, STARVING 8 | adds **FIGHTING 16** (task FIGHT, or held by an opponent) and **INJURED 32** |

- **Words 512..639, the colony table:** 8 rows of 16 words, row `c` at `512 + 16c`
  (`Agg.COLONY_TABLE_FIRST`, `Agg.COLONY_ROW_WORDS`, offsets in `WarCol`). A row is zero when
  `c ≥ colonyCount` or the scenario has no war.
- **Words 640..655, the war header:** `Agg.WAR_STATE` (0 no war, 1 running, 2 ended), `WAR_COLONY_COUNT`,
  `WAR_PLAYER_COLONY` (255 = observer), `WAR_WINNER` (255 = draw or none yet), `WAR_END_REASON`,
  `WAR_END_TICK`, `WAR_MAX_TICK`; 647..655 reserved. Words 656..767 are reserved for M4. Every
  non-war scenario leaves words 512..767 at zero, so `WAR_STATE` is 0.
- **Codec:** `war-panel.ts` (`readWarPanel`, `writeWarPanel`, `readWarColonyRow`, the enums
  `WarState`, `WarEndReason`, `NestWarState`, `WarControl`, `WarProfileId`). The reader clamps a
  corrupt colony count to 0..8.
- **Words 471..511 stay with MS** (ADR-009 addendum); the war block starts at 512 to leave them alone.
- **Frozen layout 4 helpers:** `AGGREGATE_WORDS_V4`, `AGGREGATE_BYTES_V4`,
  `ENTITY_COLUMNS_OFFSET_V4`, `slotByteLengthV4`, `slotColumnOffsetsV4`, `createSlotViewsV4`,
  `SlotViewsV4`. The layout 3 helpers (`*V3`) now use the layout 4 offsets. The snapshot-v2, -v3
  and -v4 fixtures are unchanged and still read through their own helpers; the v5 fixture is
  `fixtures/snapshot-v5/` (`buildSnapshotV5Slot`).
- **Compatibility:** none in either direction. The `ready` handshake, `SharedSnapshotReader`
  (version and slot size checks) and `CopySnapshotReader` (drops a buffer of the wrong size) all
  refuse a layout 4 peer. A save container records the snapshot layout version in its header
  (`checkSaveHeader`), so **saves written by a layout 4 build report `version` and are refused**
  by a layout 5 build, as for every earlier layout bump.

### Addendum 2026-11-30: intents stamped at the end tick

The strict reader refused `intent stamped N is not before the end tick N`, so a log exported right after pausing and painting could not be replayed. The worker stamps an intent with the next tick and the live state at export has not applied it yet, so the end tick equals the stamp. The invariant is now: every intent is stamped at or before the end tick (`tick > end` is the error). The replayer already handles this order (intent queued, then the end hash is compared at N ticks). No byte of the format changed: `INPUT_LOG_VERSION` stays, golden hashes are unchanged.

### Addendum 2026-12-02: optional `canSave` on `ready`

The worker's `ready` message has an optional `canSave?: boolean` (`packages/protocol/src/messages.ts`). The real (living) backend has no `saveState` yet, so it sends `canSave: false`; the client then turns autosave off, and F5 and the save buttons show an info toast (`saves.toast.notYet`) instead of asking the worker. A `save_failed` reply is no longer fatal. A missing field means `false` (no save writer), so a worker that does not send it never gets a save request. The field is additive and optional: `PROTOCOL_VERSION` is unchanged, and no snapshot or input-log byte changed.

### Addendum 2026-12-09: sim entity layout 3 in the input-log header

Lane M2-K moved the sim's entity column layout to version 3 (ADR-006 addendum 2026-12-09:
`nest` column, hashed `contactTick`, `size` in 0.1 mm). The FLG1 header already carries an entity
layout word (bytes 28..29) that the writer fills from `SIM_ENTITY_LAYOUT_VERSION` and the reader
checks; it is now 3, so logs written by a layout 2 build (including the old golden logs) are refused
and the golden logs were re-recorded. `INPUT_LOG_VERSION`, `PROTOCOL_VERSION` and
`SNAPSHOT_LAYOUT_VERSION` do not change: the protocol's `ENTITY_LAYOUT_VERSION` has been 3 since
MS-P0, and the snapshot columns do not depend on the sim's column placement.

---

## Addendum 2026-12-09: the real backend saves (lane M2-S)

`SimBackendReal` implements `saveState` and `loadState` (ADR-007 addendum of this date), so `ready`
carries `canSave: true` for every real scenario and `false` only for a backend without the hooks.
`initFromLoad` passes `header.antCount` to `backend.init`, so the run a load restores into has the
ant count of the saved run. A save before the first tick fails with `save_failed` (the founders are
not committed yet). No protocol field changed, so `PROTOCOL_VERSION` stays 5.

## Addendum 2026-12-11: `terrain` and `water` messages (ADR-012, lane `arch-p3-msgs`)

`FromWorker` gains `{ type: 'terrain'; buffer: ArrayBuffer }` and
`{ type: 'water'; tick: number; buffer: ArrayBuffer }`, the two messages ADR-012 §5 defined for
protocol 6 (codecs in `packages/protocol/src/terrain.ts`). P3 shipped the codecs and
`ready.terrain` but left the union variants out. `PROTOCOL_VERSION` stays 6: no build ever sent
either message, and no log, save or message byte changes. Both are transferred (the buffer is in
the transfer list). Order and the `waterHq` content rules are in the ADR-012 addendum of this
date.

## Addendum 2026-12-13: protocol 7 planned, `occupancy` message (ADR-014)

ADR-014 adds `FromWorker { type: 'occupancy'; tick; buffer }` (per-room counts of the subscribed
nest, computed in the worker outside `sim.step`, codec `occupancy.ts`) and the pure helper
`taskOfVisual` in `visual.ts`. `PROTOCOL_VERSION` 6 → 7 when lane O1 lands; the snapshot layout
(5), input log (5), entity layout (3), save format (1) and world objects format (4) do not change.
The golden logs and the golden save are rewritten format-only with unchanged hashes, as for
protocol 6. ADR-014 §3 has the wire layout; O1 records the as-built here.

## Addendum 2026-12-13: protocol 7 as built (lane O1, ADR-014)

`PROTOCOL_VERSION` is 7. The `occupancy` message is `{ type: 'occupancy'; tick; buffer }`
(transferred), codec `packages/protocol/src/occupancy.ts` (`encodeOccupancy`, `readOccupancy`,
`OccWord`, `OCCUPANCY_FORMAT` 1; the reader refuses a wrong size, format, row words, row count
outside 1..65, reserved words, a negative header field or a length that disagrees). The worker
posts it right after `soil`: on `soilSubscribe` always, then in each status round when the bytes
changed (`OccupancyStream`, `packages/app/src/worker/occupancy-stream.ts`, outside `sim.step`,
the subscribed nest only). `taskOfVisual(visual, flags)` and `TASK_NONE` are in `visual.ts`. The
stub v4 backend sends a fixed occupancy on subscribe. Snapshot layout 5, input log 5, entity
layout 3, save format 1 and soil format 1 are unchanged.

**Wire protocol vs files.** The `ready` handshake still requires equal protocol versions between
client and worker. Saves and input logs accept the compatible set {6, 7}
(`COMPATIBLE_PROTOCOLS`), so protocol 6 saves of the production build load; see the ADR-007
addendum of this date. An FLG1 log of protocol 6 is still replayable. This replaces the "golden
fixtures rewritten format-only" plan in the 2026-12-13 addendum above, except for the three
`.flg` logs, whose 2 header bytes were rewritten because the golden tests regenerate them byte
for byte.

## Addendum 2026-12-21: protocol 8, skip to the next event (lane skip-event)

`PROTOCOL_VERSION` 7 → 8. The owner asked to jump to the next event instead of waiting at 10×.
Messages (`messages.ts`, rule and event codes in `skip.ts`):

- `ToWorker { type: 'skip'; on: boolean }`: start or cancel a skip.
- `FromWorker { type: 'skipEnd'; tick; event: SkipEvent; detail }`: a skip ended or was refused.
  `detail` goes with the event (the worker-count milestone, the season 0..3, the `NestWarState`).
- `status.skipping?: boolean` (additive; absent means no) while a skip runs.

**A skip is not an input.** It adds no intent, no log record and no state: the worker only runs
ticks faster than the pacer would. The FLG1 log and the golden hashes are untouched, and a replay
never sees a skip. A test proves it: the same run stepped N ticks one by one and run to the same
tick by a skip has the same state hash and the same exported log bytes
(`worker/sim-host-skip.test.ts`). Intents that arrive during a skip are stamped at the tick they
reach as always.

**Host loop (`SimHost.skipSlice`).** While `skipOn` the loop bypasses `Pacer.begin` and steps for
at most `SKIP_BUDGET_MS` (40 ms) per pass, so the worker answers messages between passes. Every
`skipCheckEvery` (5) ticks it writes the aggregates into a preallocated buffer and asks the
pure stop rule `SkipWatch` (no allocation, outside the tick). Snapshots are published at most
every `SKIP_PUBLISH_MS` (100 ms) and status goes out at its normal 4 Hz, so the view and the
clock show progress. The pacer is not changed: a skip from 3× returns to 3× and a skip from
Pause stays paused (the skip is a look ahead, not an unpause). On the end the pacer is
resynchronised (`setPaused(paused, now)`), so there is no catch-up burst. `pause` and `speed`
intents, `skip off` and a throwing tick end the skip (`CANCELLED`, `CANCELLED`, `UNAVAILABLE`).
A debug `step` is ignored while skipping. A hidden tab does not cancel a skip (the worker is not
throttled and a skip is a fine way to wait); the hard cap `SKIP_CAP_TICKS` is one game season
(a season change stops it first, the cap is a backstop).

**Stop rule (`SkipWatch`, reads aggregates only, baselines per skip, "firsts" latched per run).**
Priority order when several happen in one check: colony ended, queen died, founding state change
(dug in, sealed, first workers, nest open), war ended, player nest attacked, rain started,
season changed, first egg / larva / pupa, first worker and then worker milestones
`1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000`, then the cap. Colony events need the
living model flag. **Refused at the start** (`skipEnd` at once, no tick): `NEEDS_SITE` while the
founding queen is LANDED, no nest exists and no `nestSite` was accepted; `COLONY_ENDED`;
`UNAVAILABLE` before init or after a halt. The page disables the button for the same reasons
(`aria-disabled`, reason as title and as the note of a press) and for scenarios without a living
colony.

**Compatibility.** Nothing else changes: snapshot layout 5, input log 5, entity layout 3, save
format 1. `COMPATIBLE_PROTOCOLS` is `{6, 7, 8}`, so earlier saves and logs stay readable; the
golden `.flg` headers carry the protocol word and were rewritten format-only (hashes and sidecars
unchanged), as for protocol 7. The `ready` handshake still requires equal versions.

## Addendum 2026-12-21: protocol 9, snapshot layout 6, input log 6 planned (ADR-015)

ADR-015 §5 and §6 define the predator contract. Lane PRED-P lands it after skip-event (protocol 8)
and records the as-built here. In summary:

- `PROTOCOL_VERSION` 9: `init.predators`, `ready.predators` and the `placePredator` intent.
- `SNAPSHOT_LAYOUT_VERSION` 6: aggregate words 656..671, and an animal block of 64 × 6 words at
  slot byte 3,136, so `ENTITY_COLUMNS_OFFSET` becomes 4,672.
- `INPUT_LOG_VERSION` 6: header byte 40 is `u8 idLength` and byte 41 is `u8 worldFlags`; record
  kind 8 `PlacePredator` has 12 bytes.
- New compatibility sets `COMPATIBLE_INPUT_LOGS` [5, 6] and, for files only,
  `COMPATIBLE_SNAPSHOT_LAYOUTS` [5, 6]. `COMPATIBLE_PROTOCOLS` becomes [6, 7, 8, 9].
- The `ready` handshake stays strict. The golden `.flg` files are rewritten format-only, and their
  hashes are unchanged.

### As built (lane PRED-P, 2026-12-21)

The contract of the section above is in `packages/protocol` and nothing simulates yet.

- **Versions.** `PROTOCOL_VERSION` 9, `SNAPSHOT_LAYOUT_VERSION` 6, `INPUT_LOG_VERSION` 6; entity
  layout 3, save format 1 and world objects 4 are unchanged. `COMPATIBLE_PROTOCOLS` [6, 7, 8, 9],
  `COMPATIBLE_INPUT_LOGS` [5, 6], `COMPATIBLE_SNAPSHOT_LAYOUTS` [5, 6] (with `isCompatibleInputLog`
  and `isCompatibleSnapshotLayout`). The shared and copy readers and the `ready` handshake accept
  only layout 6.
- **Layout 6.** Aggregate words are 768 as before. The animal block is `ANIMAL_ROWS` 64 ×
  `ANIMAL_ROW_WORDS` 6 Int32 at slot byte `ANIMAL_BLOCK_OFFSET` 3,136, so `ENTITY_COLUMNS_OFFSET`
  is 4,672 and `slotByteLength(64)` is 5,824. `SlotViews.animals` is the block. The layout 5
  helpers are frozen as `ENTITY_COLUMNS_OFFSET_V5`, `slotByteLengthV5`, `slotColumnOffsetsV5`,
  `createSlotViewsV5` and `SlotViewsV5` (`SlotViewsV4` is now `SlotViewsV5`).
- **Words 656..673** (addendum G wins over §6.1): `PRED_ENABLED` (bit0 enabled, bit1 colony below
  the predation minimum), `PRED_HWM`, `PRED_HUNTERS_ALIVE`, `PRED_PLACED_ALIVE`,
  `PRED_KILLS_HUNTER_CUM`, `PRED_KILLS_BIRD_CUM`, `BIRD_STATE`, `BIRD_KIND`, `BIRD_X`, `BIRD_Y`,
  `BIRD_RADIUS_PU`, `BIRD_PHASE_TICKS`, `BIRD_EVENTS_CUM`, `PRED_PLACE_REFUSED_CUM`,
  `PRED_LAST_KILL_TICK` (−1 = none), `PRED_LAST_KILL_X`, `PRED_LAST_KILL_Y`,
  `PRED_PLACE_REFUSED_WHY` (`PlaceRefusal`). 674..767 stay reserved. `readPredatorPanel` and
  `writePredatorPanel` (`predators.ts`) are the codec.
- **Rows.** `readAnimalRow(words, i)` and `writeAnimalRow(words, i, row)`; word 2 is heading
  (bits 0..15) and gen (16..31), word 3 is kind, state, layer and flags (`AnimalRowFlag` ALIVE 1,
  PLACED 2) in one byte each, word 4 kills, word 5 timer. Enums: `AnimalKind` (1 wolf spider, 2
  jumping spider, 3 ground beetle, 4 bird), `PredatorState` (0 SEARCH … 7 HIDE), `BirdState`,
  `WorldFlag.PREDATORS` 1, `PlaceRefusal` 0..5.
- **Messages.** `init.predators?: boolean` and `ready.predators?: boolean`, both optional with
  absent meaning false, as `ready.terrain` is (ADR-015 §6.4 wrote `ready.predators: boolean`).
  There is no new message type.
- **Intent and log.** `PlacePredatorIntent` joins `IntentPayload`; `LogKind.PlacePredator` 8 and
  `LogPayloadBytes.PlacePredator` 12; codec `writePlacePredatorPayload` and
  `readPlacePredatorPayload` (throws on non-zero pad bytes and animal 0). FLG1 v6 header: byte 40
  is `u8` id length, byte 41 `u8 worldFlags`; `decodeLogHeader` reads a log 5 as flags 0 and
  refuses unknown flag bits; `encodeLogHeader` always writes version 6. `InputLogHeader.worldFlags`
  is optional on encode and always present on decode.
- **Skip.** `SkipEvent.BIRD` 20 (the baseline bird state is NONE and the state becomes CIRCLING) and
  `SkipEvent.FIRST_PREDATOR_KILL` 21 (a latch on the sum of words 660 and 661; a kill count already
  above 0 when a skip begins counts as seen).
- **Sim.** `InputLogWriter` takes `worldFlags`; `resume` restamps log version, protocol and
  snapshot layout (a log 5 becomes a log 6 with flags 0, records unchanged); `readInputLog`
  accepts snapshot layouts 5 and 6. Record kind 8 is not read or written yet (lane PRED-S): the
  reader reports an unknown record kind and `appendIntent` throws instead of dropping the intent.
- **Fixtures.** `packages/protocol/fixtures/snapshot-v6/` (`snapshot-v6-fixture.ts`; six animal
  rows and a bird event across two slots). The three `.flg` goldens were regenerated with the writer: the
  diff is bytes 4, 6 and 30 of each (log version, protocol, snapshot layout), and the sidecars and
  hashes are unchanged. `golden-compat.test.ts` replays them with the old header words.
