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
