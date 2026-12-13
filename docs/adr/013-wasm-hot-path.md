# ADR-013: WebAssembly hot path (M3-SPEED, step W)

- Status: **Rejected by owner 2026-12-13 for WASM; the measurement protocol (decision 10) and the
  §2 profile numbers remain in force** (addendum 2026-12-13). Previously: accepted for W1 and W2 (2026-12-12,
  architect lane `adr-013`) on the owner's "build WASM".
- Date: 2026-12-12
- Governs: M3-SPEED after steps A (parked) and B (merged): lanes W1 to W5 (section 8), the new
  package `packages/kernels`, the arena in `packages/sim`, the CSP in
  `packages/app/public/_headers`, the kernel switch in the worker and in `packages/tools`.
- Targets (unchanged, ADR-006 §13, plan M3 exit gate): `bench-20k-nest` at most 10 ms mean on an
  idle machine and at most +1 ms over `bench-20k-living`. Also given to this step by the owner on
  2026-12-12: the terrain movement cost that `ster-perf` left (ADR-012 addendum "ster-perf as
  built": Code +0.67 ms against +0.5, Total +1.11 ms against +1.0).
- Sources: ADR-002 (and its addendum), ADR-003 (addendum items 11 and 12), ADR-004, ADR-006
  addenda "M2 exit re-review" and "M3-SPEED-B as built", ADR-008 §h and the addenda of
  2026-12-03 ("Rust/WebAssembly decision", part 5 "When WASM would pay off") and 2026-12-09
  (PERF-JS, PERF-JS2), ADR-012 "terrain sim budget ruling" and "ster-perf as built";
  `docs/implementation-plan.md` (M3-SPEED row); code on main `bdc0038`
  (`packages/sim/src/{ants,store,sim,scenario,fields,flowfield,nest,nest-walk,rng,spatial-hash}.ts`,
  `packages/sim/src/terrain/{sim,planes}.ts`, `packages/sim/src/detmath/angle.ts`,
  `packages/tools/src/{bench,cli}.ts`, `eslint.config.js`, `.github/workflows/ci.yml`).
- Measurements: section 2, taken for this ADR on main `bdc0038` with the host lock
  (`flock -x ~/.tmp/formicarium-host.lock`), Node 22.22.1, i5-8365U (8 threads).

---

## Summary of decisions

| # | Decision |
| --- | --- |
| 1 | **Scope: build the movement kernel first (W2), as the measured gate; port more only on the owner's answer to decision 11.** W2 is the whole **movement phase** as one kernel (`#move` with the nest sweep, tunnel and CO2 speed, crowd count, terrain speed, terrain sweep and deposit test). W3, the **forage decide batch** (every `ForageState`, with `Fields.sampleInto`, `flowfield.steer` and the nest steering), and W4, the O(hwm) scans (step pre-pass, decide walk, spatial-hash rebuild), are specified but conditional. Nurse, dig, undertaker, allocation, interactions, physiology and the colony phase stay in TypeScript. |
| 2 | **Toolchain: Rust, `#![no_std]`, no allocator, raw `extern "C"` exports, no wasm-bindgen, no wasm-opt.** Pinned by `rust-toolchain.toml` (1.100.1, target `wasm32-unknown-unknown`, profile minimal) and a dependency-free `Cargo.lock`. AssemblyScript and hand-written WAT are rejected (section 4). |
| 3 | **The built `.wasm` is committed** (`packages/kernels/dist/kernels.wasm`) so that `pnpm install && pnpm check` needs no Rust. CI rebuilds it with the pinned toolchain and fails when the bytes differ (the `gen:data` pattern). |
| 4 | **Memory: one arena.** Every typed array a kernel reads or writes (the ant column store, the spawn and active lists, the field pool and chunk tables, the spatial hash, the soil, room and flow planes, the terrain planes, the tables of ADR-002 §4) is allocated from one fixed-size arena. In the WASM path the arena is the buffer of an imported, never-growing `WebAssembly.Memory`; in the TS path it is a plain `ArrayBuffer` with the same layout. JS and WASM read the same bytes: no copy in or out. Snapshot slots stay separate `SharedArrayBuffer`s (ADR-004 is unchanged). |
| 5 | **One call per phase batch**, numbers only, no per-ant calls across the boundary. Writes to shared structures that a kernel cannot make in slot order itself (field deposits) go to an **effects buffer** in the arena, which TypeScript replays in the same order right after the call. |
| 6 | **Determinism:** the TS code stays the reference and the fallback. Rust mirrors it operation by operation (section 6); `mul_add`, fast-math, relaxed SIMD and (until an addendum) `simd128` are banned. A **differential test** runs both paths on every pinned scenario and asserts identical state hashes every 100 ticks. No golden, digest or save hash moves in any W lane. |
| 7 | **CSP:** `script-src 'self'` becomes `script-src 'self' 'wasm-unsafe-eval'` (Chromium 97, Firefox 102, Safari 16 and later; checked in the three Playwright browsers, section 7). No `'unsafe-eval'`. If WebAssembly is missing, blocked, fails to compile, has a different ABI version or fails the start-up self-test, the worker runs the TS path. |
| 8 | **The kernel choice is not sim state.** It is not hashed, saved or logged (like the speed level, ADR-002 §7). A save or an input log made on one path loads and replays on the other. |
| 9 | **Gates and stop rule:** W2 must show the movement phase at least **2× faster per tick** in WASM than in TS on `bench-20k-nest` and `bench-20k-terrain` (ADR-008 2026-12-03 part 5, condition 2). Below 1.5× the WASM programme stops and the owner decides on the targets; 1.5× to 2× goes to the architect and the owner. W3 and W4 start only on the owner's answer to decision 11 and only while section 3's estimate, redone with the measured speed-up, still reaches the target they are run for. |
| 10 | **Measurement protocol** (corrects a reading of the M3-SPEED-B addendum): the absolute target is read with the X1 rule (ADR-008 addendum 2026-12-09, PERF-JS2: default warm-up 1,500 and 1,000 ticks, three runs, median, load quoted); the relative target with `fm bench-pair bench-20k-living bench-20k-nest`, at least 5 ABBA rounds. The 9.3 ms of step B was taken with `--warmup 150 --ticks 300`, a younger colony, and is not an X1 number: with the X1 warm-up, main reads 13.0 to 14.6 ms (section 2). |
| 11 | **Finding: WASM cannot meet the relative target, and meets the absolute one only with a near-full port of decision and movement** (section 3). The +3.0 ms delta is mostly more work (nest-only walkers, rooms, unloads), spread over five phases. Porting kernels that both scenarios run cuts living as much or more, so the delta barely moves: W2 at 2× leaves +2.6 ms, W2 and W3 +2.9 ms; even an infinitely fast W2 leaves +2.3 ms. Only a whole-tick speed-up of 3× would reach +1.0 ms. The absolute 10 ms needs all of decision and movement (including nurse, dig, allocation, undertaker) at 2× or W2 to W4 at about 2.5×. The terrain lines are reachable with W2 at 2×. **The owner decides** (section 9): restate or drop the +1 ms target, and choose whether the absolute target justifies a near-full port. |

---

## 1. Context

### 1.1 Where M3-SPEED stands

- M2-PERF (ADR-003 addendum item 12) took `bench-20k-nest` from 16.07 to 14.89 ms, with the
  delta to living at +3.2 ms.
- Step A, a lazy next-step cache in `flowfield.ts`, saved 0.18 ms and is parked on
  `lane/m3-speed-a` (ADR-006 addendum "M3-SPEED-B as built").
- Step B, a LEAVE/UNLOAD steer cadence of 4 (`climate.nestFieldSteerCadenceTicks`), merged. The
  pair delta went from +3.2 to +2.8 ms (decision +1.23, movement +0.72, fields +0.27,
  interactions +0.34, physiology +0.11, colony +0.11 ms). Its profile found no further cheap JS
  win in the nest path.
- `ster-perf` (ADR-012) missed the terrain Code line by 0.17 ms and Total by 0.11 ms; the owner
  accepted the miss on 2026-12-12 and gave the rest to this step. The remaining cost is one
  random load per mover per piece (walk factor about 0.2 ms, slope, wading, sweep and the
  deposit test about 0.1 ms each).
- PERF-JS2 (ADR-008 addendum 2026-12-09) concluded that the decision phase is bound by per-slot
  memory traffic over about 45,800 slots, half of them brood, not by per-ant arithmetic.

### 1.2 The four conditions of ADR-008 (addendum 2026-12-03, part 5)

| Condition | State on 2026-12-12 |
| --- | --- |
| 1. The JS pass is done and the bench is still over target | Met: PERF-JS, PERF-JS2, M2-PERF, steps A and B are done; section 2 shows both targets missed |
| 2. A kernel micro-prototype shows at least 2× per ant | **Not yet shown.** It becomes the W2 gate (decision 9) |
| 3. The rules are stable enough for a second implementation | Partly. M3 sim lanes will change behaviour. Mitigation: port only kernels whose rules have been stable since M2 (movement, nest steering, forage decide), keep TS as the reference, and let any lane that changes a ported rule switch that kernel back to TS until the Rust side follows (section 6.5) |
| 4. The owner accepts `'wasm-unsafe-eval'` and a Rust toolchain in CI | The owner said "build WASM" on 2026-12-12. This ADR reads that as acceptance and asks for it to be confirmed in words (section 9) |

### 1.3 What a port can and cannot do (Amdahl)

A kernel that costs `T` ms in TS and runs `s` times faster in WASM saves `T (1 − 1/s)`. The
relative target is a difference of two scenarios: a kernel both scenarios run at the same cost
(for example surface search) lowers both and leaves the delta unchanged. The delta falls only by
the nest-only part of a ported kernel. The absolute target needs the whole tick to fall.

---

## 2. Measured profile (main `bdc0038`)

All runs: `fm bench <scenario> --ants 20000` (1,500 warm-up ticks, 1,000 measured) or
`fm bench-pair` (5 ABBA rounds, fresh process each side), under the host lock, 1-minute load
quoted. Another lane's `pnpm check` ran on the host between 23:37 and 23:46; runs in that window
were thrown away (one read 23.8 ms at load 6). Runs at load 1.5 to 2 read 2 to 4 ms higher than
at load 1 (nest 16.9 to 18.4 ms, living 12.2 to 14.8 ms) and are not used for absolute numbers.

### 2.1 Absolute (X1 protocol)

| Run (load before) | `bench-20k-living` | `bench-20k-nest` |
| --- | --- | --- |
| 1 (0.75 / 0.84) | 11.83 ms | 12.98 ms |
| 2 (1.31 / 1.19) | 12.80 ms | 14.64 ms |
| `bench-pair` medians (load 1.30 before, 1.12 after) | 11.71 ms | 14.65 ms |

Phases of the quietest nest run (12.98 ms): decision 6.22, movement 2.04, interactions 1.98,
sensing 0.83, physiology 0.76, intents (step pre-pass) 0.41, fields 0.40, colony 0.29 ms.
**The absolute target is missed by 3 to 4.7 ms**, not met as the M3-SPEED-B addendum read it from
its short warm-up. The section below uses 13.8 ms (the mean of the two quiet runs) as the base.

### 2.2 Relative: `fm bench-pair bench-20k-living bench-20k-nest --rounds 5`

Rounds: +3.02, +2.85, +2.99, +3.04, +2.90 ms; **median +2.99 ms** (step B recorded +2.8 ms at
7 rounds). Median phase deltas (ms): **decision +1.31, movement +0.73, interactions +0.36,
fields +0.27, physiology +0.12, colony +0.12, intents +0.05**, sensing 0.00.

### 2.3 Terrain: `fm bench-pair bench-20k-terrain bench-20k-terrain --baseline-no-terrain --rounds 5`

Load 1.12 before, 1.29 after. Rounds +1.08, +6.08 (disturbed), +1.80, +1.25, +1.04 ms; median
**Total +1.25 ms**. Phase deltas: movement +0.717, physiology +0.020, env +0.002, so **Code +0.74
ms**; decision +0.350, interactions +0.090, so Behaviour +0.44 ms. (ster-perf recorded Code +0.67
and Total +1.11 at load 1.2 to 1.5; the difference is within this pair's noise.) The absolute
tick of the terrain scene is 16.6 ms off and 17.9 ms on.

### 2.4 CPU profiles (self time)

`node --cpu-prof --import tsx packages/tools/src/cli.ts bench bench-20k-<s> --ants 20000 --ticks
600 --warmup 1500`, load 1.24 to 1.34. Self ms per tick are averaged over all 2,100 ticks
(warm-up included), so they are shares, not exact per-tick costs; the profiled measured ticks
read nest 15.86, living 12.89, terrain 18.64 ms.

| Function | nest | living | terrain | Note |
| --- | --- | --- | --- | --- |
| `AntSystem.#move` | 1.86 | 1.77 | 1.85 | movement phase body (nest lookups inlined) |
| `SpatialHash.rebuild` | 1.02 | 1.00 | 1.00 | sensing; same in all |
| `#forageInteract` | 0.83 | 0.74 | 0.74 | interactions |
| `#decideLiving` (the walk) | 0.71 | 0.69 | 0.66 | O(hwm) |
| `#explore` + `#sense` | 0.90 | 1.75 | 1.06 | surface search, fewer searchers in the nest scene |
| `#forageDecide` + `#goHome` + `#pickup` | 0.64 | 1.27 | 0.79 | surface foragers |
| `#steerLeave` + `flowfield.steer` + `#steerInNest` | 0.95 | 0.11 | 0.96 | **nest-only** forage steering |
| `NurseTask.#seekRoom` + `DigSystem.#autoMark` | 0.44 | ≈ 0 | 0.45 | **nest-only**, stay TS in this ADR |
| `NestTable.sweep` | 0.14 | ≈ 0 | 0.12 | **nest-only** movement |
| `stepPrepass` | 0.30 | 0.38 | 0.28 | O(hwm) |
| `UndertakerSystem.#findCorpse` + `#decide` | small | small | **2.33** | see 2.5 |

Reading:

- The nest's extra cost is **nest-only work**: forage steering in LEAVE and UNLOAD (about 0.95),
  nurse room search and dig marking (0.44), the nest branch of movement (sweep, tunnel and CO2
  lookups, about 0.7 by the pair), unloading in interactions (+0.36), and more field chunks
  (22 against 17, fields +0.27). Against that, the nest scene has fewer surface searchers, so its
  surface forage work is about 1.5 ms *lower* than living's.
- Forage decide as a whole costs about 2.4 ms in the nest scene and about 2.95 ms in living.

### 2.5 Side finding (not WASM)

`UndertakerSystem.#findCorpse` costs about 1.9 ms per tick in `bench-20k-terrain` (11.5 % of the
profile) and is not visible in the other two scenes. It is an algorithmic search, not a kernel
for this ADR: it is a JS item for the sim lead. The cause was not analysed here; a fix must keep
the visit order to stay hash-neutral.

---

## 3. Scope: options and estimates

### 3.1 Estimates

Speed-up `s` = TS time / WASM time for the ported code. ADR-008 (2026-12-03) estimated 1.5 to 2×
per kernel; PERF-JS2 and ster-perf found the hot paths memory-bound, which argues for the low end.
Base: absolute 13.8 ms (2.1), delta +2.99 ms (2.2), terrain Code +0.74 / Total +1.25 ms (2.3).

| Scope | Cost ported, nest / living (ms) | Delta at s = 1.5 / 2 / 3 / ∞ | Nest absolute at s = 1.5 / 2 / 3 |
| --- | --- | --- | --- |
| **W2** movement | 2.2 / 1.5 (nest-only part 0.73) | 2.75 / 2.63 / 2.51 / 2.27 | 13.1 / 12.7 / 12.3 |
| W2 + **W3** forage decide | + 2.4 / 2.95 | 2.93 / 2.90 / 2.87 / 2.82 | 12.3 / 11.5 / 10.7 |
| W2 + W3 + **W4** scans | + 2.0 / 2.0 | as W2 + W3 | 11.6 / 10.5 / 9.4 |
| All of decision + movement (nurse, dig, allocation, undertaker too) | 8.8 / 7.3 | about 2.2 / 1.8 / 1.4 / 0.6 (with interactions ported too) | 10.9 / 9.4 / 7.9 |
| Whole tick | 13.8 / 11.7 | 1.99 / 1.50 / 1.00 / 0 | 9.2 / 6.9 / 4.6 |

Terrain with W2 at s, if the terrain branch speeds up like the rest of the kernel: Code
0.74 / s, Total 1.25 − 0.74 (1 − 1/s). At s = 2: Code +0.37 (target +0.5) and Total +0.88
(target +1.0), **both met**; at s = 1.5: +0.49 and +1.00, at the edge.

### 3.2 Conclusions

1. **The relative target is out of reach for any realistic port.** The delta is extra work spread
   over five phases. A kernel that both scenes run removes more from living than from the nest
   when living runs more of it (forage decide), so W3 makes the delta slightly *worse*. Reaching
   +1.0 ms needs a whole-tick speed-up of about 3× or a 6× speed-up of decision, movement and
   interactions. Neither is plausible against ADR-008's 1.5 to 2× per kernel. What would move the
   delta is less nest-only work (the long entry path of the bench scene, ADR-006 "M2 exit
   re-review" D1, which is an owner decision) or a restated target, for example a cost per nest
   walker.
2. **The absolute target needs a near-full port.** W2 to W4 at 2× give about 10.5 ms; 10 ms needs
   about 2.5× on W2 to W4, or all of decision and movement at 2×, which pulls nurse, dig,
   allocation and undertaker (the rules that change most in M3) into Rust.
3. **W2 alone is worth building**: it meets the terrain lines at 2×, removes about 1.1 ms from
   every scene with the terrain or nest movement, and measures `s` on real kernels, which every
   later estimate needs. It is also the smallest port that exercises the whole stack (arena,
   toolchain, CSP, fallback, differential test).
4. So the order is: W1 (infrastructure), W2 (gate), then **an owner decision** on the targets
   before W3 or W4 (section 9, items 4 and 5).

---

## 4. Toolchain

### 4.1 Options

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| **Rust, `no_std`, raw exports** | LLVM optimiser; `f32`/`f64`/`i64`/`u32` with explicit wrapping maps one to one onto the ADR-002 rules (`wrapping_mul` = `Math.imul`, `as f32` = `Math.fround`); no runtime, no allocator, no glue; reproducible with a pinned toolchain; the spec names Rust (§12, "Hot-path option") | A second language in the repo and in CI; not on this host yet (installable without sudo, section 4.3) | **Chosen** |
| Rust with wasm-bindgen | Typed JS glue | Glue JS to review and pin (CLI version must equal the crate version); it allocates on the JS side for strings and slices; nothing here needs more than numbers | Rejected |
| AssemblyScript 0.28.21 | npm only, TypeScript-like, no new toolchain | Its own compiler (Binaryen) with fewer optimisations; a managed runtime (GC) unless `--runtime stub`; TS-like syntax hides that `i32`/`f64` rules differ from TS, which is the wrong trap for a bit-identical mirror; small maintainer base | Rejected |
| Hand-written WAT (wabt 1.0.36 is on the host) | No compiler at all | Several thousand lines of stack code for movement and forage decide; unreviewable | Rejected (used only for the CSP probe, section 7) |

### 4.2 Crate and build

- Package `packages/kernels` (new, owned by sim lanes, section 8):
  - `rust/` – the crate `formicarium-kernels`, `crate-type = ["cdylib"]`, **no dependencies**,
    `#![no_std]`, a `#[panic_handler]` that calls `core::arch::wasm32::unreachable()`;
  - `rust/rust-toolchain.toml` – `channel = "1.100.1"` (the stable release of 2026-11-25 in the
    channel manifest of 2026-11-27), `targets = ["wasm32-unknown-unknown"]`,
    `profile = "minimal"`;
  - `[profile.release]`: `opt-level = 3`, `lto = true`, `codegen-units = 1`, `panic = "abort"`,
    `debug = false`, `overflow-checks = false` (wrapping is written out explicitly, section 6);
  - linker flags in `rust/.cargo/config.toml`: `--import-memory`, `-zstack-size=65536`,
    `--export=__heap_base`, no `--growable-table`; no `target-cpu` and no `target-feature`
    (the defaults of the pinned release; `simd128` stays off);
  - `dist/kernels.wasm` – committed build output; `src/abi.ts` – the generated parameter-block
    layout and `KERNEL_ABI_VERSION` (section 5.4); `src/load.ts` – `instantiateKernels(module,
    memory)`, the only code that touches the `WebAssembly` global.
- Build: `pnpm wasm:build` runs `cargo build --release --locked --target wasm32-unknown-unknown`
  with `RUSTFLAGS="--remap-path-prefix=$PWD=/k --remap-path-prefix=$HOME/.cargo=/cargo"` and
  `SOURCE_DATE_EPOCH` fixed, then copies the artefact to `dist/`. The same toolchain, flags and
  lock file give the same bytes; CI proves it (decision 3).
- Rust on this host: not installed (`rustc`, `cargo`, `rustup` absent; checked 2026-12-12).
  `static.rust-lang.org` is reachable, so W1b installs `rustup` into `~/.rustup` and `~/.cargo`
  without sudo (`rustup-init -y --profile minimal --default-toolchain none`); the toolchain file
  then fetches 1.100.1 and the target. `docs/dependencies.md` gets a Rust row in that lane.
- CI: a job `wasm` (Ubuntu runner, rustup is preinstalled there) runs `rustup show` (installs
  from the toolchain file), `pnpm wasm:build`, `git diff --exit-code packages/kernels/dist`, and
  the opcode check of section 6.3. The `check`, Playwright, golden, emergence and bench jobs use
  the committed `.wasm` and need no Rust.

### 4.3 Loading

- **Worker (vite).** `packages/app/src/worker/kernels.ts` resolves the file with
  `new URL('@formicarium/kernels/dist/kernels.wasm', import.meta.url)` (vite emits it as a
  content-hashed asset under `/assets/`, cached by the existing `/assets/*` rule) and compiles it
  with `WebAssembly.compileStreaming(fetch(url))`, falling back to `compile(await
  res.arrayBuffer())` when the MIME type is not `application/wasm`. Only the worker path imports
  `@formicarium/kernels`; the main-thread lint rule of `eslint.config.js` is extended to it.
- **Node (tools, bench, golden, vitest).** `packages/tools` reads the bytes with
  `fs.readFileSync` and compiles them once per process.
- **The sim never sees `WebAssembly`.** `packages/sim` keeps its empty globals and its import
  rule (`@formicarium/data`, `@formicarium/protocol` only). It defines a `KernelPort` interface
  (plain functions over numbers) and takes an optional `kernels: KernelPort | null` in
  `createScenarioSim`; the host builds the port from the instance. `null` is the TS path.

---

## 5. Memory model

### 5.1 Options

| Option | Cost per tick | Verdict |
| --- | --- | --- |
| **Arena: the TS sim's typed arrays live in the WASM memory** | None. Both sides index the same bytes | **Chosen** |
| Copy in and out per phase | Movement alone touches about 12 columns of 45,700 slots plus planes: several MB per tick of copies, more than the kernel saves | Rejected |
| Move the column store only, copy the planes | Still copies planes on every topology commit and keeps two truths for the soil and flow planes | Rejected |
| Shared `WebAssembly.Memory` (`shared: true`) as the snapshot buffer | Would let the renderer read columns directly, but changes ADR-004's PAIR/HELD protocol and the copy fallback, and needs Atomics discipline in the sim (banned by ADR-002 §2) | Rejected; ADR-004 unchanged |

### 5.2 The arena

- `Arena` (new, `packages/sim/src/arena.ts`): a bump allocator over one buffer with
  `u8(n)`, `u16(n)`, `i16(n)`, `u32(n)`, `i32(n)`, `f32(n)`, `f64(n)`, each 8-byte aligned,
  returning a typed-array view and recording the byte offset. Allocation happens at sim
  creation and at load only; the arena is sealed before the first tick and a later call throws.
  This is ADR-003's "sized at init" rule extended from the column store to every kernel-visible
  array.
- Size: computed by a dry pass over the scenario (capacity, chunk cap, soil rows and planes,
  terrain size) before the memory is created. `WebAssembly.Memory({ initial: p, maximum: p })`
  with `p` pages of 64 KiB: the memory never grows, so `memory.buffer` is never detached and the
  views stay valid for the run. The Rust side has no allocator and so emits no `memory.grow`;
  the opcode check (section 6.3) asserts that.
- The Rust data and stack (64 KiB) sit below `__heap_base`; the arena starts at `__heap_base`
  rounded up to 8.
- In the TS path the arena is `new ArrayBuffer(size)` with the same offsets, so the TS code is
  the same code on both paths; only the systems that have a kernel branch on `kernels !== null`.
- Expected size for `bench-20k-nest`: the same bytes the sim allocates today, now in one block
  (column store about 6.5 MB at 65,536 slots, field pool and scratch about 33 MB at the 1,024
  chunk cap, soil, room and flow planes, terrain at most 16 MB at 30 m per ADR-012). W1a
  measures and records it.

### 5.3 ADR-003 mapping

| ADR-003 item | In the arena |
| --- | --- |
| Column store, one buffer, columns 8-byte aligned in registry order | Unchanged layout, now one arena block. Hash, save and snapshot code read the same views |
| Entity id `gen * 2^18 + index` | Unchanged. Kernels compute ids as `u32` (`gen << 18 | index`; at most 2^32 − 1) |
| Free bitset, `hwm`, deferred spawn and free | Stay in TypeScript and run in the commit phase, outside every kernel. A kernel never spawns or frees; `kill()` (DYING) is not called from a ported kernel in W2 and W3 |
| Scratch columns (`stepDt`, `contactTick`) | Arena columns as today; not hashed, not saved |
| Active list (`AntSystem.active`) | An arena `i32` array plus its count, written by the decide walk and read by the movement kernel |
| Zero allocation in the tick path | The Rust side cannot allocate (no allocator). The JS side calls exports with numbers only. The probe in `packages/tools/src/zero-alloc.test.ts` runs on both paths |

### 5.4 Calling convention

- **One export per batch**, for example `move_batch(params: u32, tick_lo: u32, tick_hi: u32,
  count: u32) -> u32`; the result is the number of effect records written. No per-ant call
  crosses the boundary in the tick path (V8's JS-to-WASM call is cheap, but 20,000 of them per
  phase are not, and a per-ant split would lose the inlining the kernel needs).
- **Parameter block.** A fixed `#[repr(C)]` struct in the arena that holds the byte offset of
  every column and plane a kernel uses, the map and nest sizes, and the runtime tunables it
  reads (integers and `f32` bit patterns, never JSON). TypeScript writes it at sim creation, at
  load, and in the hooks that already rebuild derived state (the topology commit for flow and
  room planes, `TerrainSim.refreshStatic` and the runoff pass for the terrain bytes). The layout
  is defined once in `packages/kernels/src/abi.ts`; a generator writes `rust/src/abi.rs` from it
  and CI diffs the output. `KERNEL_ABI_VERSION` is exported by the module and compared by the
  loader.
- **Tables.** COS_Q14, ATAN_BAM, SIGMOID_Q16, `sqrtDtQ8` and the evaporation factors are copied
  into the arena from the TS tables at sim creation. There is one source (ADR-002 §4), not a
  second generated Rust file.
- **Effects buffer.** `Fields.queueDepositScratch` allocates a field chunk at queue time, so the
  chunk allocation order follows slot order and is hashed (ADR-002 addendum item 4). The movement
  kernel does not port the chunk table: it writes `(fieldIndex, x, y, amountBits)` records in slot
  order, and TypeScript replays them through `queueDepositScratch` before the phase ends. Nothing
  in the movement phase reads the field chunks, so the replay is identical to the inline call.
  The buffer is sized to the capacity (at most one deposit per mover per tick).

### 5.5 Order inside the decision phase (W3)

The JS decide walk (`#decideLiving`) builds the active list and dispatches every handler. In W3
it dispatches every task except FORAGE and appends foragers to an arena list; one
`forage_decide_batch` call then runs them in ascending slot order. This changes the order of
row writes within the phase, not the order of draws (draws are keyed, ADR-002 §5). It is valid
only because:

1. allocation runs before the walk and is the only system that changes `task` in this phase;
2. a forage decide reads and writes its own row, the read-only field chunks (sensing does not
   flush, ADR-002 consequence 4), the nest and flow planes, and nothing another handler writes in
   this phase;
3. no other decide handler reads a forager's row.

W3 must show 2 and 3 in code review (list the columns each handler reads and writes) and by the
differential test. If either fails, the batch runs inside the walk at the forager's position
instead (one call per run of consecutive foragers), which keeps the order and costs more calls.

---

## 6. Determinism

### 6.1 Rules for the Rust side (added to ADR-002 by this ADR)

| TypeScript (ADR-002) | Rust |
| --- | --- |
| `Math.fround(a op b)` for `+ − × ÷`, `Math.sqrt` on a field value | the `f32` operation, one per `fround`, in the same order; `sqrt` through `core::arch::wasm32::f32_sqrt` |
| Plain double arithmetic on exact integers (< 2^53) or on deposit amounts | `f64` or `i64`, never `f32` and never `i32` when the JS value can pass 2^31. Example: the nest sweep's `nx * ay <= ny * ax` in `NestTable.sweep` needs `i64` |
| `x \| 0`, `Math.imul`, `>>> 0`, `& 0xffff` | `i32`/`u32` with `wrapping_add`, `wrapping_sub`, `wrapping_mul`; masks as written |
| `a >> b`, `a >>> b` | `i32 >> b` (arithmetic) and `u32 >> b` (logical); shift counts already in 0..31 |
| `Math.floor(a / b)` on integers | a floor-division helper (`div_euclid` is not floor division for a negative divisor) |
| `Math.trunc(a / b)` on integers | `/` on `i64` (truncates) |
| `Math.floor`, `Math.ceil`, `Math.trunc` on doubles | `core::arch::wasm32::f64_floor` etc. (single exact instructions; `no_std` has no `f64::floor`) |
| `Math.round` (ties toward +∞) | a helper with the JS rule, never `f64_nearest` (ties to even) |
| `Math.min`, `Math.max` on integers | integer `min`/`max` (never on floats, where NaN and −0 rules differ) |
| `(i + tick) % n` with `tick` a uint32 in a double | `u64` arithmetic (`i + tick` can pass 2^32) |
| `rand`, `randTo` (murmur3, ADR-002 §5) | a port with the §5 test vectors (`rand(1,2,3,4,5) = 0x9049dd11`, `rand(0,0,0,0,0) = 0x388db640`) as unit tests |
| Lookup tables | read from the arena copy (section 5.4), never recomputed |

Banned in the crate: `mul_add` and any fused multiply-add intrinsic, `core::intrinsics`,
`unsafe` float tricks that reinterpret NaN payloads, relaxed SIMD (ADR-002 §3), `simd128` until
an ADR-013 addendum allows it for a named kernel, `-C target-cpu=native`, and any crate
dependency. A float to integer conversion follows ADR-002 §3 (`floor` of a `fround`ed product,
then the integer cast).

### 6.2 Differential test

- `packages/tools/src/kernels-diff.test.ts` (vitest, part of `pnpm check`): for each pinned
  scenario, run the TS path and the WASM path in the same process from the same seed, compare
  `stateHash` every `HASH_INTERVAL_TICKS` (100), and on the first mismatch re-run that window
  with the per-phase section hashes of ADR-002 §7 ("debug bisect mode") and report the first
  phase and section that differ.
- Scenarios and lengths: `trail-toy` seed 7 3,000 ticks, `war-duel` seed 7 6,000, `m1-colony`
  seed 3 3,000, `m2-nest` from its golden save (1,800 ticks), `m2-founding` 3,000,
  `bench-20k-living` and `bench-20k-nest` at 20,000 ants 800 ticks after the default warm-up
  stopped early (the full run lives in the CLI, below), `bench-20k-terrain` 1,800 with the rain
  forced on (the `rain-pin` setup of ADR-012), the four `env-*` scenarios 3,000, and one run at
  reduced detail (`--reduced-detail`, focus 0,0,0,0) because `dt` up to 5 exercises the
  `sqrtDtQ8` and turn-limit paths.
- CLI: `fm kernels-diff <scenario> [--seeds N] [--ticks N]` for longer runs; W2 and W3 run it on
  `m2-nest` for a game year (28 gd) on 4 seeds before merging.
- Unit level: each ported helper (`atan2Bam`, `headingDiff`, `dispX/Y`, `rand`, the nest and
  terrain sweeps, `flowfield.steer`, `sampleInto`) gets an exported test hook in the crate and a
  randomised test (100,000 cases plus edges: zero vectors, negative positions, chunk borders,
  `dt` 1..5) against the TS function.
- Goldens: no W lane runs `pnpm golden:update`. The golden logs, `legacy-canonical.json`, the
  `m2-nest` golden save and the `rain-pin` hashes must stay as they are on both paths.

### 6.3 Opcode check

CI (job `wasm`) disassembles `dist/kernels.wasm` with wabt (`wasm2wat`, Ubuntu package) and fails
on any SIMD (`v128`, `f32x4`, `i32x4` …) instruction, any `relaxed_` instruction, `memory.grow`,
or an import other than the memory. The same check runs in vitest against the committed file
through a small decoder if wabt is not installed, so local `pnpm check` also enforces it.

### 6.4 What stays TS

The TS path is the reference: when a sim lane changes a rule in a ported kernel, it changes the
TS code first, and the Rust code must follow before that kernel's WASM path may be used again.

### 6.5 Kernel switches

`KernelPort` has one flag per kernel (`move`, `forageDecide`, `scan`). The host enables the
kernels whose ABI version matches. A lane that changes a ported rule and cannot update Rust in
the same lane turns that kernel's flag off in `packages/kernels/src/enabled.ts` (one line, in
the lane's diff); the differential test then skips it and reports it as disabled. The release
check before a deploy lists disabled kernels.

---

## 7. CSP and fallback

### 7.1 Header change (owner confirmation item, section 9)

In `packages/app/public/_headers`, the `/*` block, replace

```
script-src 'self';
```

with

```
script-src 'self' 'wasm-unsafe-eval';
```

and nothing else. `worker-src 'self'` stays; the `.wasm` file is same-origin, so
`connect-src 'self'` covers the fetch, and COEP `require-corp` needs no CORP header for a
same-origin file. vite dev and preview read the same file (`vite.config.ts`), so e2e runs with
the new header. `'unsafe-eval'` is not added.

### 7.2 Browser support (verified)

- MDN browser-compat-data (`http.headers.Content-Security-Policy.script-src.wasm-unsafe-eval`,
  fetched 2026-12-12): Chrome 97, Firefox 102, Safari 16 (iOS mirrors Safari, Edge mirrors
  Chrome).
- Probe on this host (2026-12-12, Playwright 1.65.2 browsers: Chromium 159.0.8154.6, Firefox
  159.0, WebKit 27.2). A same-origin page with the production COOP/COEP headers starts a module
  worker that fetches a 41-byte module (built with `wat2wasm`) and calls `instantiate` and
  `instantiateStreaming`. Script and module responses carry the production CSP, once as it is
  and once with only `'wasm-unsafe-eval'` added:

  | Browser | CSP as today (`script-src 'self'`) | With `'wasm-unsafe-eval'` |
  | --- | --- | --- |
  | Chromium 159 | both calls throw `CompileError` ("violates the following Content Security policy directive … 'unsafe-eval' is not an allowed source") | both succeed |
  | Firefox 159 | both throw `CompileError` ("blocked by CSP") | both succeed |
  | WebKit 27.2 | both throw `CompileError` ("Refused to create a WebAssembly object because 'unsafe-eval' or 'wasm-unsafe-eval' is not an allowed source") | both succeed |

  In all six runs the worker stayed cross-origin isolated (`crossOriginIsolated` true,
  `SharedArrayBuffer` present) and created a fixed 64 MiB `WebAssembly.Memory`
  (`initial = maximum = 1024` pages). So today's production header blocks WebAssembly in every
  engine, the one keyword is enough, and the refusal surfaces as a catchable `CompileError`,
  which is what the fallback (7.3) relies on.

### 7.3 Fallback to the TS path

The worker uses the TS path, posts no error to the UI, and logs one console line when any of
these hold: `typeof WebAssembly !== 'object'`; compile or instantiate throws (a CSP refusal is a
`CompileError` or `EvalError` depending on the engine); the memory cannot be created at the
computed size; `kernel_abi_version()` differs from `KERNEL_ABI_VERSION`; the start-up self-test
fails (the murmur3 and `atan2Bam` test vectors and one `move_batch` over a fixed 64-ant fixture
against its TS result, under 1 ms). The probe in 7.2 shows the first case for a CSP refusal in
all three engines. URL `?kernels=ts` forces the TS path and `?kernels=wasm`
fails loudly instead of falling back (for e2e). The worker reports the path it uses in `ready`
(`kernels: 'wasm' | 'ts'`), which is a protocol change: `PROTOCOL_VERSION` 6 to 7 with an
ADR-004 addendum, in lane W1c.

---

## 8. Lane plan

Ownership follows CLAUDE.md: sim lanes own `sim`, `tools`, `data`, `config`, `eslint.config.js`
and the new `packages/kernels`; client lanes own `app`, `render`, `ui`, `protocol` and `e2e`;
this lane owns `docs/adr`. No W lane changes a hash, so the F12 rule of the ADR-006 "M2 exit
re-review" addendum does not trigger; if a lane does move one, it stops and reports.

| Lane | Kind, agent | Owns (files) | Depends on | Gates to merge |
| --- | --- | --- | --- | --- |
| **W1a Arena** | sim, developer | `packages/sim/src/arena.ts` (new); the constructors of `store.ts`, `spatial-hash.ts`, `soil.ts`, `nest.ts`, `rooms.ts` (room id and tunnel capacity planes), `climate.ts` (the per-room CO2 speed table read by `NestNavigation.speedQ8At`), `terrain/planes.ts`, `terrain/sim.ts`, the active list in `ants.ts`; arena sizing in `scenario.ts` and the save restore path. Only the arrays W2 reads or writes; W3 extends the arena to `fields.ts` and `flowfield.ts` | nothing (no Rust) | Hash-neutral: trail-toy, war-duel, m1-colony seed 3, the 28 `legacy-canonical.json` digests, the `m2-nest` golden save, `rain-pin` and `terrain-digests.json` unchanged; zero-alloc probe; `pnpm check`; e2e in three browsers (the worker builds the sim); `fm bench-pair` main against the lane on `bench-20k-nest` within ±0.2 ms; arena size of each bench scenario recorded |
| **W1b Kernels package and toolchain** | sim, developer (CI job by devops) | `packages/kernels/**` (new), `KernelPort` in `packages/sim/src/kernels.ts`, the optional `kernels` argument of `createScenarioSim`, `packages/tools` loader, `--kernels ts\|wasm` on `fm run`, `fm bench` and `fm bench-pair` (`--variant-kernels`), `fm kernels-diff`, `kernels-diff.test.ts`, the opcode check, `eslint.config.js` (kernels is worker-only), the `wasm` job in `.github/workflows/ci.yml`, `docs/dependencies.md` Rust row, CLAUDE.md command list | W1a for the memory import (the crate and CI job can start in parallel) | Two clean builds give identical bytes, CI rebuild diff is empty; murmur3 and `atan2Bam` vectors pass through the test hooks; the differential harness runs every pinned scenario with no kernel enabled; `pnpm check` passes on a PATH without `cargo`; opcode check passes |
| **W1c Client wiring** | client, frontend-dev | `packages/app/public/_headers` (the one CSP change, after the owner's yes), `packages/app/src/worker/kernels.ts`, `sim-host.ts` and `real-backend.ts` wiring, `?kernels=`, `ready.kernels` in `packages/protocol` with `PROTOCOL_VERSION` 7, `e2e/kernels.spec.ts`, a report-only browser bench | W1b (`dist/kernels.wasm`, loader); can merge before W2 with only the test hooks in the module | e2e in Chromium, Firefox and WebKit: `ready.kernels` is `wasm` by default and `ts` with `?kernels=ts`; the browser golden e2e (expected hash from the sidecar) passes on both paths; the nest-golden cross-load passes on both; no CSP violation in the console; save and load budget e2e unchanged; main-thread bundle unchanged, worker asset sizes recorded. The architect writes the ADR-004 addendum from the lane's report |
| **W2 Movement kernel (the gate)** | sim, developer | `packages/kernels/rust/src/movement.rs` and helpers (sweeps, speed factors, crowd count, effects buffer), the kernel branch of `AntSystem.#move`, the effects replay in `fields.ts` | W1a, W1b | Differential test on every pinned scenario and at reduced detail; `fm kernels-diff m2-nest --seeds 4 --days 28`; zero-alloc probe on both paths; **speed gate: movement phase mean (TS / WASM) ≥ 2.0** on `bench-20k-nest` and `bench-20k-terrain`, read from `fm bench-pair` with the same scenario on both sides and `--variant-kernels wasm`, 5 ABBA rounds, load quoted; report the pair delta and the terrain Code line with the kernel on; e2e golden in three browsers with the kernel on (needs W1c) |
| **W3 Forage decide batch** | sim, developer | `packages/kernels/rust/src/forage.rs` (`sampleInto`, `flowfield.steer`, the nest steering, `#explore`, `#goHome`, `FEED_AT_SOURCE`), the batch split in `#decideLiving`, the arena for `fields.ts` and `flowfield.ts` planes | W2 passed its gate, and the owner approved it (section 9 item 5) | As W2, plus the review list of section 5.5 (columns read and written by each decide handler); speed gate on the forage part of decision ≥ 2.0; report the pair delta (expected to rise slightly, section 3) and the X1 reading of `bench-20k-nest` |
| **W4 Scans (only if needed)** | sim, developer | step pre-pass, decide walk and spatial-hash rebuild as kernels | W3, the owner's approval, and section 3 redone with the measured speed-ups says W4 reaches 10 ms | As W3; the absolute X1 target |

Order and conflicts:

1. W1a and W1b start in parallel (no shared files except `scenario.ts`, where W1b adds only the
   optional argument; W1a merges first, W1b rebases).
2. W1c starts after W1b merges and needs the owner's yes on the CSP (section 9) before it merges.
   It may run alongside W2.
3. W2, W3 and W4 each touch `ants.ts`. They run one at a time, and while one is open no other sim
   lane edits `#move`, `#forageDecide` or the steering methods (the same rule as ADR-012 §9
   conflict note 1 for S-TER). M3 sim lanes that need those methods wait or coordinate through
   the lead.
4. Benches: one bench lane at a time on the host lock (ADR-012 addendum "terrain sim budget
   ruling"). Speed gates are read only from runs at a 1-minute load under 1.6, quoted.
5. **Stop rule.** After W2: movement speed-up < 1.5× → stop the programme, report, owner decides
   (section 9 item 6); 1.5× to 2× → architect addendum with a revised estimate, owner decides
   whether W3 runs. At or above 2×, W2 merges and the programme pauses for the owner's answer to
   section 9 items 4 and 5. After W3: run W4 only when section 3's estimate with the measured
   speed-ups says it reaches the absolute target; otherwise report and the owner decides.
6. Every W lane ends as CLAUDE.md says: rebase, `pnpm check` (plus e2e for W1a, W1c and any lane
   with the kernel on in the browser), ff-merge, push, remove the worktree, `git branch -d`.

---

## 9. Owner confirmation items

The owner's "build WASM" (2026-12-12) is read as covering items 1 and 2, which ADR-008
(addendum 2026-12-03, part 5, condition 4) names as owner conditions. They change the security
posture and the toolchain, so they are listed for an explicit yes before W1b and W1c merge:

1. **CSP:** `script-src 'self' 'wasm-unsafe-eval'` in production and preview (section 7.1). It
   allows the page and the worker to compile WebAssembly from same-origin bytes. It does not
   allow `eval` or `new Function`.
2. **Rust in CI and in the repo:** a pinned Rust toolchain (1.100.1, `wasm32-unknown-unknown`),
   a new CI job `wasm`, a committed `.wasm` binary of a few tens of KB, and `rustup` installed
   user-locally on this host (no sudo).
3. **Two implementations of the ported kernels** for as long as WASM is used: every rule change
   in movement or forage decide costs a Rust change too, or a kernel switched off (section 6.5).
4. **The relative target (+1 ms over living).** Section 3 shows that no realistic WASM port
   reaches it (W2 at 2× leaves +2.6 ms; W2 and W3 +2.9 ms). Choices: (a) restate it, for
   example as a cost per nest walker or as "no worse than +3 ms", (b) change the bench scene's
   entry path (ADR-006 "M2 exit re-review" D1, already an owner item), (c) drop it and keep the
   absolute target only. **Recommended: (c), with the delta reported in every speed lane.**
5. **The absolute target (10 ms) and the size of the port.** Measured with the X1 protocol, main
   reads 13.0 to 14.6 ms (section 2.1), not the 9.3 ms of step B's short warm-up. Reaching 10 ms
   needs W2 to W4 at about 2.5×, or a port of all of decision and movement (nurse, dig,
   allocation and undertaker too) at 2×. Choices after W2 reports its speed-up: (a) approve W3
   and W4 if the redone estimate reaches 10 ms, (b) approve a near-full decision port with the
   cost of item 3 for every M3 to M5 rule change in those systems, (c) accept the gap (it counts
   inside M4's 25 ms budget, as the terrain miss does). **Recommended: decide after W2**, with
   (c) as the default if W2 measures under 2×.
6. **Stop rule** (decision 9): if W2 shows less than 1.5×, the WASM programme stops (W1 stays
   merged as dormant infrastructure only if the owner wants it; otherwise it is reverted) and
   the targets come back to the owner, with the behaviour-changing JS options of ADR-008
   PERF-JS2 "What is left" (brood out of the walked slot range) and the `#findCorpse` item of
   section 2.5.

---

## 10. Consequences and risks

1. **Second implementation.** Every ported rule exists twice. The differential test makes a
   divergence loud, the kernel switches make it cheap to park, and the scope stays at kernels
   whose rules have not changed since M2. Nurse, dig and allocation are deliberately out.
2. **Memory-bound kernels gain less than arithmetic ones.** PERF-JS2 found the decision phase
   bound by memory traffic and ster-perf found the terrain cost to be one random load per mover.
   WASM removes bounds checks, boxing risk and deopts, and lets LLVM keep the hot columns in
   registers, but cannot make a cache miss cheaper. That is why W2 is a measured gate before
   anything else is ported.
3. **Browser numbers.** The targets are Node numbers. V8 runs the same WASM in Node and Chromium;
   SpiderMonkey and JavaScriptCore differ. W1c adds a report-only browser bench (Chromium,
   WebKit) of the TS and WASM paths; Firefox here has no WebGL but runs the worker.
4. **One large allocation.** The arena is one block of tens of MB instead of many smaller ones;
   a device that could allocate the pieces may fail the block. The fallback then uses an
   `ArrayBuffer` arena (TS path), which needs the same block. If this shows up on phones, the
   TS path may keep separate buffers; that is a W1a decision with a measurement.
5. **Golden and save compatibility.** No format changes: the entity layout, save format and
   input log are untouched (decision 8). `PROTOCOL_VERSION` moves once (section 7.3).
6. **Bundle size.** The worker gains the `.wasm` asset (expected tens of KB; W2 records it) and a
   loader of about 2 KB. The main-thread bundle is unchanged.

---

## Addendum 2026-12-13: owner rejects WASM; JavaScript plan for the 10 ms goal (lane `adr-013b`)

### Owner decisions (section 9 answered, 2026-12-13)

| Item (section 9) | Owner answer | Effect |
| --- | --- | --- |
| 1. CSP `'wasm-unsafe-eval'` | Approved in principle, moot | `packages/app/public/_headers` is **not** changed. |
| 2. Rust in the repo and CI | **No.** AssemblyScript was offered as the alternative; the owner chose "Stop WASM, JS only" | The WASM programme (W1a arena, W1b kernels, W1c client, W2 to W4) is **not pursued**. No `packages/kernels`, no arena refactor, no protocol 7 for it. Decisions 1 to 9 of the summary table and sections 4 to 8 are void. |
| 3. Two implementations | Moot | TypeScript stays the only implementation. |
| 4. Relative target (+1 ms over `bench-20k-living`) | **Dropped** | Every speed lane still reports the `fm bench-pair bench-20k-living bench-20k-nest` delta (at least 5 ABBA rounds) and its phase split. |
| 5. Absolute target (`bench-20k-nest` at most 10 ms mean) | **Stays, pursued in JavaScript** | Read with the X1 rule as in decision 10 (1,500 warm-up and 1,000 measured ticks, three runs, median, load quoted). The CI 25 ms gate stays. |
| Terrain lines (ADR-012 "ster-perf as built") | The earlier owner ruling stands | The miss (Code +0.74, Total +1.25 ms, section 2.3) is accepted; no lane is owed for it. |

**Still in force:** decision 10 (measurement protocol), section 2 (profile on `bdc0038`), section
1.3 (Amdahl reading) and section 2.5 (the `#findCorpse` finding). Section 3's estimates were for
WASM and are kept only as a record.

### Tunnels and underground nests are core (owner, 2026-12-13)

The owner: "I want tunnels and underground nests even with penalty." So:

1. Tunnels, underground nests and their rules (nest steering, the flow fields, CO2 and tunnel
   speed, congestion, rooms, nurse room search, digging, the bench scene's entry path) are
   **never simplified, reduced or switched off to meet a speed target**. The owner accepts the
   tick-time cost they carry.
2. `bench-20k-nest` at most 10 ms is therefore a **goal for behaviour-preserving JavaScript
   optimisation, not a gate** that can cut or degrade nest features. The **CI 25 ms gate stays the
   hard limit.**
3. "Behaviour-preserving" means hash-neutral: every pinned golden, digest and save hash stays
   unchanged, and the lane says so in its addendum. A speed idea that moves a hash is out of scope
   for M3-SPEED unless the owner approves it by name.
4. Excluded from the plan below on this ground: a shorter entry path in the bench scene (ADR-006
   "M2 exit re-review" D1), longer nest steer cadences beyond step B's 4 ticks, taking brood out of
   the walked slot range (ADR-008 PERF-JS2 option (b), which changes slot assignment and hashes),
   and any cut to nest-only work.

### JavaScript leads, ranked by expected ms

Costs are the section 2.4 self times (shares over 2,100 ticks, load 1.24 to 1.34) and the section
2.2 pair deltas. "Expected" is the architect's estimate of a hash-neutral saving, not a
measurement; each lane measures with the X1 rule and the pair.

| # | Lead | Measured cost | Expected saving | Files | Touches `ants.ts` |
| --- | --- | --- | --- | --- | --- |
| 1 | `UndertakerSystem.#findCorpse` (section 2.5): an algorithmic search, about 1.9 ms per tick in `bench-20k-terrain` (11.5 % of that profile), not visible in the other scenes. The likely hot spot is `#reachable` (`nav.reachable`) per candidate corpse; the lane confirms this before changing anything. Keep the visit order and the scan cap (`#scanMax`) so the chosen corpse is the same | 1.9 ms (terrain) | 1.0 to 1.8 ms on `bench-20k-terrain`; about 0 on `bench-20k-nest`, where it does not show | `undertaker.ts` (and `nest-walk.ts` if the cache sits there) | No |
| 2 | Nest forage steering in LEAVE and UNLOAD (`#steerLeave`, `flowfield.steer`, `#steerInNest`): nest-only | 0.95 ms (nest), 0.96 (terrain) | 0.2 to 0.4 ms. Step A (lazy next-step cache) saved 0.18 ms; a per-cell next-step table per field rebuilt in the topology commit, with exactly the same tie-breaks, is the candidate. Cadence stays at 4 | `ants.ts`, `flowfield.ts` | **Yes** |
| 3 | Nest branch of movement (`#move`: `NestTable.sweep`, tunnel and CO2 speed lookups, crowd count): nest-only | about 0.7 ms (pair movement delta +0.73; sweep alone 0.14) | 0.2 to 0.3 ms: hoist per-cell lookups into one packed per-cell table, avoid repeated plane reads per mover | `ants.ts`, `nest.ts` | **Yes** |
| 4 | Nurse room search and dig marking (`NurseTask.#seekRoom`, `DigSystem.#autoMark`): nest-only | 0.44 ms | 0.15 to 0.3 ms: cache per-room answers per tick or per topology change, same results in the same order | `nurse.ts`, `dig.ts` | No |
| 5 | Field chunks, 22 against 17 in living (fields +0.27 ms in the pair) | 0.27 ms | up to 0.1 ms: cheaper per-chunk evaporation and diffusion work. The chunk count itself follows from nest deposits and is not reduced | `fields.ts` | No |

**Total expected on `bench-20k-nest`: about 0.55 to 1.1 ms**, from 13.8 ms (section 2.1) to about
12.7 to 13.3 ms. **These leads do not reach 10 ms on their own.** The next hash-neutral candidates,
for after the five above and each a measured lane: fewer columns touched per slot in the decision
walk and `stepPrepass` (ADR-008 PERF-JS2 "layout change"; decision walk 0.71, prepass 0.30 ms),
`SpatialHash.rebuild` (1.02 ms, every scene) and `#forageInteract` (0.83 ms). These help living
as well, which no longer matters now that the relative target is dropped. If the absolute goal is
still missed after them, the gap stands under the owner's ruling above (inside M4's 25 ms
budget).

### Order and lane rules

1. Leads 2 and 3 both edit `ants.ts` and **run one at a time** (2 first, then 3, each rebased on
   the other's merge). They also serialize with any M3 sim lane that edits `ants.ts`.
2. Leads 1, 4 and 5 do not touch `ants.ts` and may run in parallel with each other and with one
   `ants.ts` lane, provided their files do not overlap (`nurse.ts` and `dig.ts` belong to lead 4
   only while it runs).
3. Every lane: hash-neutral (all pins unchanged, `pnpm golden:update` not run), the allocation
   probe green, X1 before and after on the same host with the load quoted, the living/nest pair
   delta and phase split reported, and `bench-20k-terrain` reported for lead 1.

