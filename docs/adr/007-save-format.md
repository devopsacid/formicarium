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
