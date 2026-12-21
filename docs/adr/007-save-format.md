# ADR-007: Save format

- Status: Proposed (2026-11-29). Architect's working decisions for M2.9; points for the owner
  are in §10.
- Date: 2026-11-29
- Governs: saves and loads in `packages/sim` (state sections), `protocol` (file and message
  codecs), `app` (worker save host, IndexedDB storage, compression), `ui` (save menu) and
  `tools` (`fm save`, `fm load`).
- Sources: `docs/spec.md` §12 (IndexedDB, one compressed binary snapshot per slot, export and
  import as a file, 2–10 MB), §13 (save format header, columns, sparse chunk tables, input log,
  versioned migrations from the first public build; save and load ≤ 2 s); ADR-002 §7 (state hash,
  "at save, after load"); ADR-003 (columns, free bitset, scratch columns); ADR-004 §8 and its
  addenda (FLG1 header with `startTick` and start hash; "replaying a log with `startTick ≠ 0` is
  refused until saves exist"); ADR-005 §9 (data hash and saves); ADR-006 (soil planes, derived
  structures, topology commit); code at main `8f59abc` (`packages/sim/src/{sim,hash,store,
  trophallaxis}.ts`, `packages/protocol/src/input-log.ts`).

## Summary of decisions

| # | Decision |
| --- | --- |
| 1 | **A save is the hashed state plus pending input.** One section interface does both jobs: each state section writes the same words to the hasher and to the save writer, and has a `read` that restores them. Anything that changes the future must be in a section; derived structures are rebuilt after load. |
| 2 | Cross-tick scratch becomes state: `contactTick` is hashed from entity layout 3 (ADR-006 §11.1). An audit list (§2.3) is closed by a save-continue test, not by reading code. |
| 3 | File: an uncompressed 64-byte header plus metadata, then a body of tagged sections (state sections in tag order, PENDING intents, the input log as an FLG1 record), compressed with deflate-raw. A murmur3 checksum of the uncompressed body and the state hash at the save tick are in the header. |
| 4 | **Guarantee:** within one build, load then continue gives the same checkpoint hashes as the uninterrupted run, in Node and in all three browsers. The load is refused unless the hash recomputed after load equals the header's hash. |
| 5 | Storage: IndexedDB database `formicarium-saves`, stores `slots` (metadata) and `files` (bytes), written in one transaction. Three rotating autosaves, one quicksave and eight manual slots. Export and import use the same bytes as a `.fmsave` file. |
| 6 | Autosave every 5 real minutes of unpaused play, at the next tick boundary, and before a new world replaces the current one. |
| 7 | Versions: `SAVE_FORMAT_VERSION` 1 and a version per section. No migrations before the first public build: a save loads only on a build with the same format, layouts and data hash. From the first public build every section change ships a migration and a frozen fixture save. |
| 8 | Budget at 20,000 ants: the tick loop pauses only for the copy (≤ 150 ms); save ≤ 2 s and load ≤ 2 s end to end in Chromium, gated in CI. |
| 9 | Two work packages: M2-S (sim, tools) and F-S (app, ui); P2 (ADR-006 §15) carries the codecs. |

---

## 1. Context and options

Spec §13 sketches the format: "header (version, seed, tick, map id), then raw typed-array columns
per component, sparse chunk tables for terrain deltas and pheromones, and the input log". The
determinism stack (ADR-002) already writes every piece of sim state into the state hash, in a
fixed order, every 100 ticks.

**What to store:** (a) the input log only, replayed on load; (b) a state snapshot; (c) a snapshot
plus the log. (a) costs a full replay on every load (a game year is 201,600 ticks, minutes even
headless) and breaks on any rule change. (b) loses the replay. **(c)**: the snapshot for loading,
the log for replays and bug reports.

**How to serialise the state:** (i) a second, hand-written serialiser per system; (ii) reuse the
hash sections. (i) drifts from the hash: a field saved but not hashed, or hashed but not saved,
breaks either replay checks or loads silently. **(ii)**: the hash already defines "all the state";
a save is that stream with a reader.

---

## 2. What is saved

### 2.1 State sections

`HashSection` (`packages/sim/src/sim.ts`) becomes:

```ts
interface WordSink   { word(w: number): void; bytes(u32: Uint32Array, u8: Uint8Array, offset: number, length: number): void }
interface WordSource { word(): number; bytes(u8: Uint8Array, offset: number, length: number): void }

interface StateSection {
  readonly tag: number;
  readonly version: number;              // bumped when the words change (§6)
  wordCount(w: World): number;
  write(sink: WordSink, w: World): void; // StateHasher and SaveWriter both implement WordSink
  read(src: WordSource, w: World): void; // restores exactly what write wrote
}
```

- The hash is `write` into `StateHasher`; the save is `write` into `SaveWriter` (a growable
  buffer, outside the tick path, so allocation is allowed); the load is `read`. The declared and
  written word counts are checked in all three, as `Sim.hash` does today.
- **Rule:** a section writes raw restorable state, never a summary. Amount64 as two words, Float32
  field cells as bit patterns, lazy-evaporation ticks as stored (hashing never flushes, ADR-002 §7).
- **ENTITIES:** `hwm`, then each hashed column's bytes `[0, hwm)` (ADR-002 §7). On read the store
  writes the columns, zeroes `[hwm, capacity)`, and rebuilds the free bitset and its hint from the
  ALIVE flag. A save is taken only at a tick boundary, where no slot is DYING and the spawn queue
  is empty; the writer asserts both.
- **FIELDS:** chunks in ascending key. On read, chunks are allocated in that order, so pool slot
  numbers may differ from the saved run. Rule: no sim result may depend on a chunk's pool slot
  (the save-continue test would show it).
- **SOIL** (ADR-006 §12) and every other section follow the same pattern.

### 2.2 Not saved, rebuilt after load

Spatial hash, zone and tag boxes, rooms, distance fields, climate, preferred rooms (ADR-006 §12
topology commit rule makes them a function of the planes), the field display streamer, bridge and
pacing state, `sim.stats`, `lastCheckpoint`. After `read`, `restoreDerived()` runs one full
topology commit per active nest. The worker restarts paused at 1×; speed is not sim state
(ADR-002 §7).

### 2.3 Cross-tick state that is not in the hash today

| Item | Status |
| --- | --- |
| `contactTick` (scratch column S2) | **Confirmed state**: `trophallaxis.ts` skips an ant while `stamp − contactTick < bout`, across ticks. Hashed from entity layout 3 (M2-K) |
| `AllocationState.#queenSlot`, `QueenSystem.#slot` and `#count`, `AntSystem.#ringK`, the spatial hash's lazy `order()` | **To verify** (M2-S): each must be rebuilt inside the tick before it is read, or move into a section |
| anything else | the save-continue test (§7) finds it |

A missing item is fixed by hashing it (a layout or section version bump), never by saving it
outside the hash. So "save = hash + pending input" stays true by construction.

### 2.4 Pending input and the log

- **PENDING:** intents already validated and stamped for ticks ≥ T (the save tick) but not yet
  applied, in queue order, in their log record encoding.
- **LOG:** the run's input log from its start through T, as an FLG1 file (current
  `INPUT_LOG_VERSION`), ending with an End record whose hash equals the header's hash. After a
  load, the worker's log continues from this prefix, so an exported log of a loaded game still
  replays from its start.
- **Rebase.** If the log prefix exceeds `MAX_EMBEDDED_LOG_BYTES` (4 MiB), or the save was migrated
  (§6), the embedded log restarts at T: header `startTick = T`, `startHashA/B` = the state hash at
  T. Replaying such a log needs the save as its base: `fm replay --base <file.fmsave>` and the
  worker replay with a base. This removes ADR-004's "`startTick ≠ 0` refused" rule for logs that
  come with a base, and only for them.

---

## 3. File format (`.fmsave`, little-endian)

### 3.1 Header (64 bytes, uncompressed)

| Offset | Field |
| --- | --- |
| 0 | `u32 magic` 0x31565346 ("FSV1") |
| 4 | `u16 saveFormatVersion` (1) |
| 6 | `u16 flags`: bit0 body compressed (deflate-raw), bit1 log rebased |
| 8 | `u16 protocolVersion`, @10 `u16 entityLayoutVersion` (the sim's), @12 `u16 inputLogVersion`, @14 `u16 snapshotLayoutVersion` |
| 16 | `u32 dataHash` (ADR-005 §8, the run's) |
| 20 | `u32 seed` |
| 24 | `u32 tick` (= `sim.nextTick`, ticks executed) |
| 28 | `u32 capacity`, @32 `u32 antCount` (as in the log header) |
| 36 | `u32 hashA`, @40 `u32 hashB`: state hash at `tick` |
| 44 | `u32 bodyBytes` (uncompressed), @48 `u32 storedBytes` |
| 52 | `u32 bodyChecksum`: murmur3_32 (seed 0) of the uncompressed body |
| 56 | `u8 setupKind`, `u8 difficulty`, `u16 idLength` (as FLG1 v4 @40–@43) |
| 60 | `u16 metaBytes`, `u16 0` |

Then `idLength` ASCII bytes of the scenario id or `<biome>/<start>`, zero-padded to 4; then
`metaBytes` of UTF-8 JSON (≤ 2,048 bytes; display only, not hashed: slot name, play time, game
day, workers, queen alive, build id), zero-padded to 4; then the stored body.

### 3.2 Body (compressed as one stream)

Records: `u16 tag, u16 version, u32 byteLength`, payload, zero pad to 4.

| Tag | Content |
| --- | --- |
| 1–0x6F | state sections, ascending tag (HEADER 1, ENTITIES 2, WORLD 3, FIELDS 4, COLONY 5, NESTS 6, EVENTS 7, DEATH 9, ALLOC 10, SOIL 11, later ones); payload = the section's words |
| 0x7E | PENDING intents |
| 0x7F | LOG (FLG1 bytes) |

Unknown tags, a missing registered section, a section version this build cannot read (without a
migration, §6), a length that disagrees with `wordCount` after read, or bytes after the LOG record
make the file invalid.

### 3.3 Compression

- The worker compresses with `CompressionStream('deflate-raw')` and decompresses with
  `DecompressionStream`; `fm` tools use Node's `zlib` (`deflateRawSync`, `inflateRawSync`). The
  sim never compresses (it stays pure).
- Compressed bytes are never hashed; only the uncompressed body's checksum and the state hash
  count, so different deflate implementations are fine.
- If the API is missing, the body is stored uncompressed (flag bit0 = 0); loading such a file
  works everywhere.
- Expected sizes at 20,000 adults and about 26,000 brood (capacity 65,536): entities about
  4.6 MB raw (about 100 bytes per slot × hwm of about 46,000), fields 2–6 MB raw (150–400 chunks of 16 KB), soil
  0.2–0.5 MB per nest, the rest under 0.5 MB. About 8–12 MB raw, 2–5 MB stored; spec §12 says 2–10
  MB.

---

## 4. Determinism guarantee and load checks

- **Guarantee.** For the same build (equal `saveFormatVersion`, protocol, entity and snapshot
  layouts, input log version and data hash): `load(save(state at T))` followed by n ticks with the
  same input yields the same checkpoint hashes as the uninterrupted run for every tick after T.
- **Load sequence (worker, and `fm load`):**
  1. header checks: magic, versions (§6), capacity ≤ the client cap (65,536, ADR-004 addendum
     2026-11-29), sizes within caps (§5.4);
  2. decompress with an abort at `bodyBytes`; checksum;
  3. build an empty sim for the run's scenario or setup and capacity; data hash must equal the
     header's;
  4. `read` every section in tag order; `restoreDerived()`;
  5. `validateState()`: ids and generations consistent with the ALIVE flag, layers valid,
     positions inside their layer's extent and in air cells underground, stores and amounts
     non-negative and within Amount64, nest rows consistent with entrances, carried entities
     carried by a living carrier;
  6. compute the state hash; it must equal `hashA/hashB` of the header;
  7. restore PENDING into the intent queue; open the log with the LOG prefix.
  Any failure refuses the load with a reason code (§8) and leaves the current run untouched.

---

## 5. Storage, export and import (client)

### 5.1 IndexedDB

- Database `formicarium-saves`, version 1. Object stores:
  - `slots` (keyPath `id`): `{ id, kind: 'auto' | 'quick' | 'manual', name, savedAtMs, tick,
    gameDay, season, scenarioOrSetup, seed, workers, queenAlive, nests, playTimeMs, buildId,
    saveFormatVersion, dataHash, storedBytes }`;
  - `files` (key `id`): the whole `.fmsave` bytes as an `ArrayBuffer`.
- Slot ids: `auto-1`, `auto-2`, `auto-3` (rotating: the oldest is overwritten), `quick`,
  `slot-1` … `slot-8`.
- A save writes both stores in one `readwrite` transaction, so a slot never shows without its
  file. Listing reads only `slots`.
- `navigator.storage.persist()` is asked once, on the first manual save (not on autosave).
  `QuotaExceededError` shows a message with an export button; the previous file in that slot
  stays (the transaction aborts).
- Storage code runs on the main thread (`packages/app/src/storage/`); the worker produces and
  consumes the bytes and transfers them (zero copy).

### 5.2 Export and import

- Export downloads the stored bytes unchanged as `formicarium-<id>-seed<seed>-day<d>.fmsave`
  (id with `/` replaced by `_`).
- Import: file picker or drop on the save menu; the header is checked on the main thread before
  anything else (magic, version, sizes); then the user loads it now or stores it in a manual slot.
- Saves never leave the browser; no network request is involved, the CSP is unchanged.

### 5.3 Autosave

- The main thread counts unpaused wall time. After 5 real minutes since the last save (any kind),
  it asks the worker for a save; the worker takes it at the next tick boundary and the result goes
  to the next `auto-*` slot.
- Also before "New world" replaces a running world (the existing `confirmNew` dialog gains a
  "save first" choice that is on by default).
- No save on `pagehide`: IndexedDB writes there are not reliable, and a half-written save is
  impossible anyway (§5.1), so the 5-minute autosave is the bound on lost play.
- An autosave never interrupts input: the sim pauses only for the copy (§5.5).

### 5.4 Limits (protecting the loader)

| Limit | Value |
| --- | --- |
| `MAX_SAVE_FILE_BYTES` (stored) | 64 MiB |
| `MAX_SAVE_BODY_BYTES` (uncompressed, declared and enforced while inflating) | 256 MiB |
| `MAX_EMBEDDED_LOG_BYTES` | 4 MiB (above: rebase, §2.4) |
| metadata JSON | 2,048 bytes |

### 5.5 Time budget at 20,000 ants (Chromium, reference laptop)

| Step | Where | Budget |
| --- | --- | --- |
| serialise sections into one buffer | worker, between two ticks (sim paused) | ≤ 150 ms |
| compress (stream, ticks continue between chunks) | worker | ≤ 700 ms |
| transfer and IndexedDB write | main | ≤ 500 ms |
| **save total** | | **≤ 2 s** (spec §13) |
| IndexedDB read | main | ≤ 300 ms |
| decompress and checksum | worker | ≤ 400 ms |
| read sections, `restoreDerived` (fields and rooms of every nest), `validateState`, hash | worker | ≤ 800 ms |
| **load total** | | **≤ 2 s** |

---

## 6. Versions and migrations

- `SAVE_FORMAT_VERSION` = 1 covers the header and the body framing; each section has its own
  `version` (starting at 1 for every section in M2).
- **Before the first public build** (the first production deploy, plan M5.13): no migrations. A
  save loads only when the save format, protocol, entity layout, snapshot layout, input log
  version and data hash all equal the build's. Otherwise the load is refused with the reason
  "saved by another version", and the file can still be exported. This is the ADR-005 §9 default.
- **From the first public build:**
  - Every change to a section's words bumps its `version` and adds
    `packages/sim/src/save/migrate/<tag>-v<n>.ts`: a pure, deterministic function from the
    version-n words (with read access to the other sections' decoded words) to version n+1.
    Migrations chain.
  - Each public release freezes one fixture save in `packages/tools/fixtures/saves/<release>.fmsave`;
    a test loads every frozen fixture on the current build, runs 1,000 ticks and checks invariants
    (not a hash: rules may have changed).
  - A data-hash change (tuning) is allowed on load: the run continues under the current data, the
    header's old data hash is kept in the metadata, the log is rebased at the load tick, and the UI
    says that the rules changed since the save.
  - The determinism guarantee (§4) holds only within one build. A migrated save is a new start
    point, not a continuation of the old replay.
- `saveFormatVersion` changes (header or framing) also get a migration once public.

---

## 7. Tests and gates

| Test | Where | What |
| --- | --- | --- |
| Section round trip | sim unit | for every registered section: `read(write(S))` then `write` gives identical words; declared word counts match |
| Save-continue | sim unit (Node), part of `pnpm check` | for `trail-toy`, `m1-colony`, `m2-founding`, `m2-nest`, `m2-rain-collapse`: run 3,000 ticks uninterrupted; in a second run save at ticks {1, 99, 100, 437, 1,009, 2,222} (mid-window, at checkpoints, during a dig and during rain), load into a fresh sim through the full file path (compression included), continue to 3,000; every later checkpoint equals the uninterrupted run. Includes a run with speed 10 and a focus rectangle (reduced detail) |
| Save-continue, long | `fm nest save-gate`, nightly | `m2-nest` for one game year (201,600 ticks) with a save every game day |
| Derived equals rebuild | sim unit | at random ticks, rooms, fields and climate equal a rebuild from the planes (ADR-006 §12) |
| Golden save | Node and browsers | `packages/tools/fixtures/golden/m2-nest.fmsave` and its sidecar `.fmsave.json` (tick, expected hash after continuing 600 ticks). Regenerated only with `pnpm golden:update`, which then rewrites it with the golden log |
| Cross-browser load | e2e (Chromium, Firefox, WebKit) | load the golden save, continue 600 ticks, compare with the sidecar; save in Chromium, export, import in Firefox and WebKit, continue, compare hashes |
| Budget | e2e, Chromium gated, others reported | `bench-20k-nest` state: save ≤ 2 s, load ≤ 2 s (§5.5) |
| Loader hardening | protocol and app unit | truncated, oversized, wrong-checksum, unknown-tag, wrong-version and zip-bomb files are refused with the right code |
| UI | e2e | save to a slot, list, load, delete, export, import, autosave rotation, quota error message, EN and SK |

---

## 8. What the client needs

### 8.1 Protocol 5 messages (codecs in P2)

```ts
// ToWorker
{ type: 'save'; requestId: number }
// init gains `load?: ArrayBuffer` (exactly one of scenario, setup and load selects the world;
// capacity comes from the file header and must be passed equal)
// FromWorker
{ type: 'saved'; requestId: number; tick: number; file: ArrayBuffer }            // transferred
{ type: 'loaded'; tick: number; hashA: number; hashB: number; rebased: boolean }  // after ready
{ type: 'error'; code: 'save_failed' | 'load_refused'; reason?: LoadRefusal; message: string }
type LoadRefusal = 'magic' | 'version' | 'data_hash' | 'checksum' | 'too_large' | 'corrupt' | 'hash_mismatch' | 'capacity';
```

The save header codec, the body framing, the limits and `LoadRefusal` live in
`packages/protocol/src/save-format.ts` (pure, no sim import), so the main thread can check an
imported file's header without the worker.

### 8.2 UI

- A **save menu** (dialog from the HUD): slot list with name, game day and season, workers,
  queen state, play time, saved-at time, build; actions save here, load, rename, delete, export;
  import (picker and drop). Keyboard and screen-reader accessible (focus trap, labelled buttons).
- **Quicksave and quickload** keys (F5 and F9 by default; remappable with M5.12).
- An **autosave indicator** (small, no modal) and an error toast with the reason text.
- **New world** dialog: "save the current world first" (on by default) and a "load a save" entry.
- After a load the run is paused; the time bar shows it.
- All strings are i18n keys in `en.ts` and `sk.ts` (CLAUDE.md); counts with `plural()`, numbers
  with `formatNumber()`, dates with the locale.

---

## 9. Lanes

| WP | Owner | Scope | Files owned (exclusive while open) | Needs | Done when |
| --- | --- | --- | --- | --- | --- |
| **M2-S** Save and load, sim side | developer | §2 (`StateSection.read` for the sections it owns, PENDING, LOG prefix, rebase), `packages/sim/src/save/{writer,reader,restore,validate-state}.ts`, the §2.3 audit, `restoreDerived`; `fm save`, `fm load --continue`, `fm replay --base`; the save-continue and round-trip tests; the golden save fixture and its `golden:update` step | `packages/sim/src/save/**`, `packages/tools/src/{save,load,replay}.ts`, `packages/tools/fixtures/golden/m2-nest.fmsave*`; section `read` functions of files no open lane owns | M2-K (`StateSection` interface, layout 3) | §7 Node tests green; `fm load --continue` of a game-year save matches the uninterrupted hash |
| **F-S** Saves UI and storage | frontend-dev | §5, §8: `packages/app/src/storage/**` (IndexedDB, slots, quota), `packages/app/src/worker/save-host.ts` (save at a tick boundary, compression, load into a fresh host), autosave timer, export and import, the save menu, quick keys, New world integration, i18n EN/SK | `packages/app/src/storage/**`, `packages/app/src/worker/save-host.ts`, `packages/ui/src/saves/**`, `packages/ui/src/i18n/**` (after F-N), `e2e/saves*.spec.ts` | P2; real files after M2-S | §7 browser tests green; tester-ui pass |

P2 (ADR-006 §15) carries `save-format.ts` and the messages. Order: P2 → M2-K → M2-S and F-S in
parallel (F-S against a stub that returns a fixed file) → the golden save in M2-E.

---

## 10. Decisions for the owner

| # | Question | Architect's recommendation |
| --- | --- | --- |
| V1 | No save compatibility until the first public build | Accept: until then a format change only refuses old saves; it keeps M2–M5 free to change the state. |
| V2 | Autosave cadence 5 real minutes, three rotating slots | Accept; tune after playtests. |
| V3 | After the first public build, a tuning change lets old saves continue under new rules (log rebased) | Accept: refusing every save after each balance patch would punish players. |

---

## Addendum 2026-12-09: M2-S as built (`lane/m2-s`)

M2-S built the sim side of §2, §4 and §7: save capture, restore, `validateState`, the §2.3 audit,
the CLI and the golden save. No sim hash moved (trail-toy `cfcf824cd9eee1f0`, war-duel
`e7cb84d54d7172a1`, m1-colony seed 3 at 3,000 ticks `f04fd50efbf24d3e`, all unchanged).

**Code.** `packages/sim/src/save/`: `words.ts` (`SaveWriter` as the `WordSink`, `SaveReader` as the
`WordSource`), `writer.ts` (`captureSave(colony, { antCount, log })` returns the same shape as the
worker's `SaveSnapshot`), `restore.ts` (`restoreSave(colony, { body, hashA, hashB })`,
`restoreDerived(colony)`), `validate-state.ts` (`validateState(colony)` returns the first problem
or null). `packages/tools/src/{save,load,replay}.ts` add `.fmsave` packing with Node's `zlib`,
`fm save`, `fm load --continue N [--log out.flg]` and `fm replay --base <file.fmsave>`.
Every registered hash section is now a `StateSection` with a `version` and a `read` (FIELDS, DEATH,
ALLOC, EVENTS, the living COLONY section and WAR were write-only before; `Sim.unsavedSectionTags()`
is empty for every scenario and a test asserts it). The war section keeps the version word it
already wrote as its first word.

**Decisions where the text was silent.**

- **FIELDS read.** `read` frees every chunk and allocates the saved ones in ascending key order,
  so pool slots differ from the saved run (no result depends on a slot: the save-continue test
  shows it). The per-row nonzero extents are only an optimisation that has to be a superset, so a
  loaded chunk gets the full extent. The queued deposits come back as slots looked up by key.
- **PENDING payload** is bare FLG1 intent records (no header), in queue order
  (`encodeIntentRecords` / `decodeIntentRecords` in `input-log.ts`, which split the record loop out
  of `readInputLog`). It is absent when nothing is queued.
- **LOG prefix.** The embedded log is the run's log with the intents stamped at or after the save
  tick removed (they are PENDING) and a new End record at the save tick with the header hash, so
  `readInputLog` accepts it. After a load, `InputLogWriter.resume` drops the End record and the
  restored pending intents are appended again, so a log exported from a loaded run is the same
  bytes as the uninterrupted run's (`real-backend-save.test.ts` checks it for four scenarios).
- **Rebase** (§2.4) happens when the prefix is over `MAX_EMBEDDED_LOG_BYTES` or when the caller has
  no log (`fm save` of a state reached without recording): header `startTick = T`, start hash = the
  state hash at T, flag bit1 set. `replayLog` no longer refuses `startTick != 0` up front; it needs
  the sim the factory returns to be at the log's start tick and to hash to its start hash, else it
  throws (a fresh sim, as before) or fails with "the base state is not the log start". That is the
  `fm replay --base` rule; a log with a base is the only exception to "`startTick != 0` refused".
- **A save at tick 0 is refused**: the founders are still in the spawn queue, so the state is not
  complete (`captureSave` asserts an empty spawn queue and no DYING slot). The worker answers
  `save_failed` with that message; the first tick passes within 100 ms of play.
- **Section errors.** An exception inside a `read` is reported as `corrupt` with the tag; a section
  version this build cannot read is `version`; words left over after a read are `corrupt`;
  `validateState` problems are `corrupt`; a recomputed hash that differs is `hash_mismatch`; a
  header data hash that differs from the rebuilt run's is `data_hash` (checked by the caller,
  `loadSaveFile` and `SimBackendReal.loadState`).
- **`validateState`** checks: `hwm` and the live count against the ALIVE flags; per living entity
  the generation, kind, layer (surface or the layer of an active nest), position (inside the
  surface, or inside the nest section and in an air cell), the nest column, no DYING slot, and a
  CARRIED corpse carried by a living entity; piles non-negative; nest stores integer, non-negative
  and within 2^53; entrance lists that name entrances of the same nest; entrance rows with a valid
  nest.
- **Composed setups** (`setupKind` 1) are not loadable yet: the sim has no setup loader (the real
  backend takes a scenario id only), so such a file is refused as `version`.

**§2.3 audit result** (closed by the save-continue tests; as a mutant check, removing both slot
rebuilds below makes the m1-colony tests fail at the save at tick 99):

| Item | Result |
| --- | --- |
| `contactTick` | hashed since layout 3 (M2-K); round-trips with ENTITIES |
| `QueenSystem.#slot` | read by `#lay` between two evaluations: rebuilt by `QueenSystem.restoreDerived` (first living queen per colony; empty when the save is within the first evaluation period, as in the saved run). `#count` is refilled by every evaluation before it is read |
| `AllocationSystem.#queenSlot` | read by the nurses: rebuilt by `AllocationSystem.restoreDerived` (a queen counts once her first due tick has passed; stale slots of dead queens are not rebuilt, every reader checks `kind` and `ALIVE`) |
| `AllocationState.bufferNg` | set at each window close before the colony phase and the stimuli read it, in the same tick (window = period = 10): derived, not saved |
| `AntSystem.#ringK`, the war alarm's `#ringK` | written by `#ringBest` immediately before every read: scratch |
| spatial hash `order()` | rebuilt by the `sensing` phase before any system reads it |
| `stepDt` (scratch column) | recomputed by the step prepass every tick |
| field brush stamps | a per-stroke counter against an array that only has to differ from it: starts clean |
| trophallaxis counters (`TrophCounters`) | **not saved**, diagnostic only (they never feed back into the sim); they restart at 0 after a load, so the colony panel's exchange counts restart too |

**Tests.** `packages/sim/src/save/save.test.ts` (section round trip for trail-toy, war-duel,
m1-colony, m2-nest, m2-rain-collapse, m2-founding; every section is a state section; PENDING, log
prefix and rebase; `validateState`), `packages/tools/src/save-continue.test.ts` (the §7 save-continue
through the file path with compression: saves at ticks 1, 99, 100, 437, 1,009 and 2,222, each
continued to tick 3,000, on nine variants including m1-colony, m2-nest and trail-toy at speed 10 with a focus rectangle and
intents pending at the save), `save-cli.test.ts`, `golden-save.test.ts`,
`packages/app/src/worker/real-backend-save.test.ts`, and the saves e2e block on the real sim.
`fm load --continue` of a save at tick 100,037 of a game year (201,600 ticks) matches the
uninterrupted run's checkpoints and end hash: m2-nest seed 3 `68bbf76df97ac985` (1,016
checkpoints identical).

**Golden save.** `packages/tools/fixtures/golden/m2-nest.fmsave` (m2-nest, seed 7, saved at tick
1,200) and `.fmsave.json` (`tick`, `hash`, and `finalHash` after `continueTicks` = 600). `pnpm
golden:update` now also runs `golden:update:save`. The file changes whenever a section's words or
the sim's behaviour change (M2-N and M2-H do both), so a lane that moves the golden log also
regenerates this one; `golden-save.test.ts` fails otherwise. The browser legs of the golden save
(ADR-007 §7) are not written: they belong to M2-E with the cross-browser import test.

**Client.** The real backend now saves (`canSave: true`): `SimBackendReal.saveState` and
`loadState` call `captureSave` and `restoreSave`, and `initFromLoad` passes the file's ant count to
`init` so a toy scenario with a custom count is rebuilt as saved. The saves e2e block that asserted
"the real sim cannot save yet" now saves and loads the real sim and checks that the loaded run
reaches the uninterrupted run's checkpoint hash.

**Not done.** `fm nest save-gate` (the nightly of §7) is not built; the game-year check above was
run by hand with `fm save` and `fm load --continue`. The load budget (§5.5) is not measured at
20,000 ants; the save and load code paths copy each section three times (writer, payload, body),
which is the first place to look if a gate fails. Sections added by M2-N and M2-H (rooms and
climate are derived, so nothing; disease state is theirs) must bring their own `read`.

## Addendum 2026-12-10: carried brood in `validateState` (lane SAVE-BROOD)

`validateState` (§4 step 5) refused any save taken while a nurse carried an egg, larva or pupa
(`carried but not a corpse`), because M2-C brood carrying sets `Flag.CARRIED` on the brood item.
Loading such a save failed as `corrupt`. The check now accepts a carried CORPSE or BROOD item
whose `taskTarget` is the id of a living carrier of the same generation, and for BROOD also
requires the carrier to be a worker that holds it both ways (`carriedType` BROOD, `carriedAmount`
and `taskTarget` equal the item id). A dead or missing carrier, or one that does not hold the item,
is still `corrupt`. A carried type above SOIL is rejected too. The reverse direction (a carrier
whose item is gone) is not checked: an eclosion or death inside the tick leaves the nurse stale
until its next step. SOIL, food and prey carries have no flag; they live only in the carrier's
`carriedType` and `carriedAmount`, which need no cross-check. No format change, no version bump,
no hash moves.

## Addendum 2026-12-10: save and load budgets measured at 20k ants (lane `m2-x`)

`e2e/save-budget.spec.ts` measures the §7 "Budget" row in the page, on the real backend with the
tools-only scenario `bench-20k-nest` (the e2e build accepts it in `?scenario=`; the production build
does not). The scene is 45,741 live entities (about 20k adult ants plus brood and the rest), run
600 ticks while paused. **Save** is the F5 request to the "Saved" toast (worker serialisation, the
transfer and the IndexedDB write). **Load** is the F9 request to the first frame that shows the
restored tick, across the page reload that a load needs (new worker, restore, first render; the
HUD tick that marks the frame is written at about 4 Hz, which adds up to 250 ms). Median of three
runs per browser, one page per run. The host was shared with other lanes, so the load average is
part of the result.

| Browser | Host load avg | Save runs (ms) | Save median | Load runs (ms) | Load median |
| ------- | ------------- | -------------- | ----------- | -------------- | ----------- |
| Chromium (first run) | 8 to 7.5 | 574, 471, 499 | **499 ms** | 1117, 983, 977 | **983 ms** |
| Chromium (second run) | 15.5 | 1287, 1002, 1163 | **1163 ms** | 2754, 2582, 2649 | **2649 ms** |
| Chromium (third run, beside a parallel nest-real e2e) | 17 to 22 | 1789, 1642, 1814 | **1789 ms** | 4010, 4524, 3977 | **4010 ms** |
| Firefox | 14.5 to 12.3 | 445, 449, 422 | 445 ms | 1649, 1757, 1633 | 1649 ms |
| WebKit | 11.5 to 13.2 | 623, 550, 508 | 550 ms | 2000, 1803, 1789 | 1803 ms |

Result: the save budget (<= 2 s) holds in every run. The load budget holds at a moderate host load
(Chromium 0.98 s at load 8) and is over only under heavy load (2.65 s at load 15.5 and 4.0 s at load 17 to 22 with another e2e running beside it, where the load
time is dominated by the new worker and the first frame on software GL, which the CPU contention
slows more than the save). The Chromium load assert is therefore sensitive to host load: on a shared host run it alone (`--workers=1`, nothing else running). The assert was not loosened: Chromium asserts both medians <= 2 s;
Firefox and WebKit report only. If CI runners show the load number flaking, re-measure on an idle
host before changing it. The numbers print as `BUDGET {...}` and go to the JSON file named by
`FM_BUDGET_OUT`. This closes the "not done" budget row of the M2-S addendum, with that
load-dependence on record.

## Addendum 2026-12-13: wire protocol vs save compatibility (lane O1, ADR-014)

**Rule.** A save, and the input log inside it, is accepted when its `protocolVersion` is the
build's or both are in `COMPATIBLE_PROTOCOLS` (`versions.ts`), now `[6, 7]`. Every other value
(5, 0, 8, 65535) is refused as `version` with the existing message `save refused: version`.
The entity layout, input log version and snapshot layout words still need equality, so a
compatible protocol never excuses another version. The client/worker `ready` handshake stays
strict equality with `PROTOCOL_VERSION`.

**Why it is sound.** Production runs protocol 6 (da6b154, deployed 2026-12-12), so players hold
protocol 6 saves. Protocol 7 adds only the `occupancy` worker message and the pure helper
`taskOfVisual`: no save section, record, column or hash changes (save format 1, entity layout 3,
snapshot layout 5, input log 5). The protocol word in the file headers is the only difference
between a protocol 6 and a protocol 7 file of the same run. This supersedes ADR-014 §5, which
planned to refuse protocol 6 saves and rewrite every fixture.

**Two readers had to change, not one.** A save embeds an input log (`LOG` section) whose own
header carries the protocol. `restore.ts` resumes it through `InputLogWriter.resume`, which calls
`readInputLog`, which required equality, so a header-only change would have refused protocol 6
saves as `corrupt`. Now `readInputLog` (`packages/sim/src/input-log.ts`, the only sim file touched)
accepts the same set, and `InputLogWriter.resume` stamps the current `PROTOCOL_VERSION` into the
resumed header, so the next save and any exported log of a continued run are protocol 7 in both
headers. Nothing hashed is read: the golden replay hashes are unchanged.

**Tests.** `save-compat.test.ts` (app worker): `m2-nest-p6.fmsave`, written by the da6b154 build
with `fm save` (byte-identical to the then committed golden save), loads on the protocol 7 build,
continues 600 ticks to the sidecar `finalHash`, and its re-save and exported log read back with
protocol 7; protocol 5 and malformed words (0, 8, 65535) are refused with `version`.
`v4-contract.test.ts`: `checkSaveHeader` accepts 6 and 7, refuses the others, and a compatible
protocol does not excuse another version. `input-log.test.ts`: `readInputLog` accepts 6 and 7 and
refuses 5, 0, 8, 65535; `resume` keeps every byte but the protocol word.

**Fixtures.** `m2-nest.fmsave` stays a protocol 6 file and is now the standing compatibility
fixture (with the pinned copy `m2-nest-p6.fmsave`). The three `.flg` golden logs are rewritten
format-only (2 header bytes each; the tests reproduce them byte for byte with the new writer);
the sidecars are byte-identical.

**Future bumps.** A protocol is added to `COMPATIBLE_PROTOCOLS` only when files of the old and
new protocol differ in nothing but the header word. A bump that changes any saved byte or log
record must not be added and keeps refusing old files.

## Addendum 2026-12-21: world flags at @62, older saves stay loadable (ADR-015)

ADR-015 §6.4 and §6.5 (planned; PRED-P records the as-built):

- The reserved header u16 at @62 becomes `worldFlags` (bit0 PREDATORS; other bits are refused as
  `version`). It must equal the embedded log header's flags. `SAVE_FORMAT_VERSION` stays 1.
- `checkSaveHeader` accepts input log 5 or 6 and snapshot layout 5 or 6. A file holds no snapshot
  bytes, and a v5 log is a subset of v6.
- A save from before predators therefore loads with predators off: same data hash, no ANIMALS
  section.
- With predators on, the body gains the ANIMALS section (tag 14).
- Fixture: `packages/tools/fixtures/saves/env-garden-pre-predators.fmsave`.

### As built (lane PRED-P, 2026-12-21)

- `SaveHeaderOffset.WORLD_FLAGS` 62 replaces `RESERVED`. `decodeSaveHeader` refuses bits other than
  `WorldFlag.PREDATORS` as `version`; `encodeSaveHeader` throws on them and writes 0 when
  `worldFlags` is absent. A decoded header always has `worldFlags`.
- `checkSaveHeader` accepts an input log version in `COMPATIBLE_INPUT_LOGS` and a snapshot layout in
  `COMPATIBLE_SNAPSHOT_LAYOUTS` when the build's own value is in the set too (the rule it already
  had for protocols). Entity layout stays strict.
- `checkSaveWorldFlags(headerFlags, logFlags)` returns `corrupt` on a mismatch. The loader calls it
  after reading the LOG record: that call belongs to the PRED-S restore work (no save can carry the
  flag until the sim writes it, so today both are 0).
- `packages/tools/fixtures/saves/env-garden-pre-predators.fmsave` was recorded on the protocol 8
  build (`fm save --scenario env-garden --seed 7 --ticks 1200 --ants 200 --capacity 4096
  --continue-ticks 600`): state hash `3d62758580beef17` at tick 1200 and `c794e0b6ce01ed4c` after
  600 more. `pre-predator-save.test.ts` loads it on the current build.
