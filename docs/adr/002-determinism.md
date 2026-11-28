# ADR-002: Determinism

- Status: Accepted
- Date: 2026-11-28
- Governs: M0.3 kernel (fixed point, tables, RNG, hash), M0.5 fields, M0.6 agent, all later systems
- Sources: `docs/spec.md` §12 "Loop" and constraints, §13 key algorithms and testing;
  `docs/implementation-plan.md` §3 item 1, §4 lint rules, §5 core rules, §8 risks

## Context

Golden replays must give the same state hash in Chrome, Firefox, Safari and Node (spec §13
"Testing", plan M0 exit gate), and the field and agent step may later move to Rust/WebAssembly
behind the same boundary (spec §12). ECMA-262 specifies `+ − × ÷`, `Math.sqrt`, `Math.fround`,
`Math.imul` and the rounding functions exactly; `Math.sin/cos/tan/atan2/exp/log/pow`, `**`,
`hypot` and `cbrt` are "implementation-approximated" and differ between engines. JS engines do
not contract `a*b+c` into FMA, so plain double arithmetic is reproducible, but a WASM port would
use f32.

## Decision

Sim state is **integers plus Float32 pheromone fields**, nothing else. Doubles appear only as
transient carriers of exact integers (< 2^53) or inside the Float32 discipline below.

### 1. Numeric formats

| Quantity | Type | Unit / format |
| --- | --- | --- |
| Position x, y | Int32 | position unit `pu` = 1/256 cm. Cell 1 cm = `x >> 8`; field cell 2 cm = `x >> 9`; spatial-hash bucket 4 cm = `x >> 10`; field chunk 128 cm = `x >> 15` |
| Axes | — | x east, y south (screen-aligned). Origin at map corner; all valid positions ≥ 0 |
| Heading | Uint16 | binary angle, 65,536 steps per turn; 0 = +x, 16,384 = +y. Add with `& 0xFFFF` |
| Speed | Uint16 | 1/4096 cm per tick (3 cm/s = 1229); max 16 cm/tick |
| Displacement | Int32 | `dx = (speed * COS_Q14[h >>> 4] + 131072) >> 18` (round half up; product < 2^31); same for dy with sin; ×`dt` after rounding |
| Antenna offset | Uint16 | 30° = 5,461 steps; left = `h − 5461`, right = `h + 5461` |
| Probability | Uint32 | Q16, 0..65,536 inclusive; hit if `(u >>> 16) < p` |
| Pheromone value | Float32 | dimensionless field units, ≥ 0, finite |
| Thresholds, stimulus | Uint8 / Int32 | Q8 (M1, ADR-005 confirms) |
| Energy, food amounts | Int32 | fixed point, unit set by ADR-005 |
| Tick | uint32 in a JS number | never `| 0` |

Integer rules: int32 results via `| 0`, uint32 via `>>> 0`, wrapping multiply via `Math.imul`.
Truncating division `(a / b) | 0` and flooring `Math.floor(a / b)` are exact for |a|, |b| < 2^31
(a correctly rounded quotient of such integers cannot round across an integer). Products that may
exceed 2^31 are computed as doubles only while < 2^53. Integer square root:
`r = Math.floor(Math.sqrt(n)); if (r * r > n) r--; else if ((r + 1) * (r + 1) <= n) r++;` (n < 2^52).

### 2. Allowed and banned operations in `packages/sim`

- Allowed: `+ − * / %` on integers within the rules above; bit operators; `Math.abs, sign, min,
  max, floor, ceil, round, trunc, fround, imul, clz32, sqrt`; typed arrays; `BigInt` at init only.
- Banned (lint, plan §4): `Math.random`, `Date`, `performance`, all other `Math` functions,
  the `**` operator, `Number.prototype.toFixed` and string formatting of numbers in state paths,
  `for…in`, iteration over `Map`/`Set` where order affects state (use sorted typed arrays),
  `Array.prototype.sort` without a total-order comparator, `Atomics` and threads (the sim is
  single-threaded).
- Data loading: `JSON.parse` is deterministic; data numbers have at most 15 significant digits
  (schema rule, ADR-005). Fractional tunables are converted once at init to fixed point
  (`Math.round(v * 2^q)`) or `Math.fround(v)`.

### 3. Float32 field discipline

Every operation on a field value is one IEEE-754 binary32 operation: wrap each single `+ − × ÷`
or `Math.sqrt` in `Math.fround`, e.g. `v = Math.fround(v + Math.fround(d * w))`. Computing in
double and rounding once to float32 equals the binary32 result for these five operations
(53 ≥ 2·24 + 2), so the TS reference and a Rust `f32`/WASM SIMD port are bit-identical. Rust
code must not use `mul_add`; WASM relaxed-SIMD is banned. Further rules:

- Fixed evaluation order wherever several values combine. Diffusion (5-point, every 5 ticks,
  read from a frozen copy, never in place):
  `lap = fr(fr(fr(w + e) + fr(n + s)) − fr(4 * c)); out = fr(c + fr(D * lap))`, with `fr` =
  `Math.fround`, neighbours from adjacent chunks, missing chunks read as 0; `D` ≤ 0.2 (stability).
- Values below the field floor become exactly 0 after evaporation and diffusion. Chunk sums
  (freeing rule) are accumulated with `fround` in ascending cell index.
- Float to integer only via `Math.floor(Math.fround(x * 2^k))` with k fixed per use.
- No NaN or ±Infinity in state (NaN payloads are engine-specific and would change the hash).
  Test and debug builds scan fields at every hash checkpoint and fail on non-finite values.

### 4. Lookup tables

Constant tables are generated offline and committed, so no engine computes a transcendental:

| Table | Size, type | Content |
| --- | --- | --- |
| `COS_Q14` | 4,096 × Int16 | `round(16384 · cos(2πi/4096))`; sin = `COS_Q14[(i − 1024) & 4095]` |
| `ATAN_BAM` | 1,025 × Uint16 | `round(atan(i/1024) · 65536 / 2π)`, 0..8,192 (first octant) |
| `SIGMOID_Q16` | 1,024 × Uint32 | `round(65536 / (1 + e^(−x)))`, x = (i − 512)/64, i.e. x ∈ [−8, 8) |

- Generator: `packages/tools/src/gen-tables.ts`, `BigInt` fixed point with 96 fractional bits
  (π from a 40-digit literal, range-reduced Taylor series for cos and exp, argument halving for
  atan). It aborts if any value lies within 2^−40 of a rounding boundary, which also proves that
  any engine's `Math.cos` (error < 1 ulp ≈ 2^−52) would round to the same integer.
- Output: `packages/sim/src/generated/tables.ts` with integer literals plus a murmur3 hash of
  each table. CI regenerates and diffs; a unit test rehashes the tables.
- `atan2Bam(dy, dx)`: octant reduction, ratio `r = Math.floor((min * 1024 + (max >> 1)) / max)`,
  angle `ATAN_BAM[r]` or `16384 − ATAN_BAM[r]`, then quadrant mirroring; (0, 0) → 0.
- Sigmoid lookup: `i = clamp(Math.floor(Math.fround(x * 64)) + 512, 0, 1023)`.
- Data-dependent constants are computed at init by deterministic algorithms, never per tick:
  - **Evaporation.** Half-life `H` ticks → per-tick factor `k` (float32) = the float32 in
    [0.5, 1) found by binary search over its bit pattern for the smallest `k` with
    `powF32(k, H) ≥ 0.5`, then the closer to 0.5 of `k` and its predecessor (tie → predecessor).
    `powF32(k, n)` is square-and-multiply in ascending bit order with `fround` after every multiply.
    Per field type and evaporation class (substrate, rain) store `K2[i] = k^(2^i)`, i = 0..31,
    and `K_SMALL[0..15] = powF32(k, Δt)`. Lazy evaporation multiplies by `powF32(k, Δt)`
    (`K_SMALL` when Δt < 16). Test vector: H = 2,400 → `k` bits `0x3f7fed13`.
  - Other init-time curves (Q10 temperature table, M3) use the `BigInt` fixed-point helpers in
    `packages/sim/src/detmath/` and are rounded to integers or float32.

### 5. Counter-based RNG

No generator holds state. Each draw hashes its full key with MurmurHash3_x86_32 over five
32-bit words, seeded with the run seed:

```ts
const mixK = (k: number) => Math.imul(((k = Math.imul(k, 0xcc9e2d51)) << 15) | (k >>> 17), 0x1b873593);
const mixH = (h: number, k: number) => { h ^= mixK(k); h = (h << 13) | (h >>> 19); return (Math.imul(h, 5) + 0xe6546b64) | 0; };
const fmix = (h: number) => { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; };
/** uint32 draw for (seed, system, tick, entity, draw). */
export function rand(seed: number, system: number, tick: number, entity: number, draw: number): number {
  let h = seed | 0;
  h = mixH(h, system); h = mixH(h, tick); h = mixH(h, entity); h = mixH(h, draw);
  return fmix(h ^ 20);
}
// Test vectors: rand(1,2,3,4,5) = 0x9049dd11; rand(0,0,0,0,0) = 0x388db640
```

- `seed`: uint32 run seed. `system`: `systemId | (storeId << 16)` with `SystemId` constants
  `INTENTS 1, ENV 2, FIELDS 3, SENSING 4, DECISION 5, MOVEMENT 6, INTERACT 7, PHYSIO 8, COLONY 9,
  POPULATION 10, WORLDGEN 11, SPAWN 12` (values never reused) and `storeId` 0 = ants (ADR-003). `entity`: full entity id with generation (ADR-003) or a chunk key for
  non-entity draws. `draw`: a local counter starting at 0 for each (system, tick, entity), in
  code order. Results therefore do not depend on iteration order or on skipped agents.
- Derived forms: uniform `[0, n)` = `Math.floor(u * n / 4294967296)` (n < 2^21); triangular
  noise = `(u & 0xffff) + (u >>> 16) − 65535`; Bernoulli as in §1.

### 6. Iteration order

Entities in ascending slot index; field chunks in ascending chunk key (ADR-003); stencil
neighbours W, E, N, S; spatial-hash buckets built by a stable counting sort (ascending index
within a bucket) and queried row-major. A system either writes only the current entity's own
columns, or collects pairwise effects and resolves them in ascending (lower index, higher index)
order. Structural changes (spawn, free) are deferred to the end of the tick (ADR-003).

### 7. State hash

- Algorithm: two MurmurHash3_x86_32 lanes over one stream of little-endian uint32 words,
  seeds `0x464f524d` and `0x9747b28c`, finalised with the stream byte length. Printed as
  16 hex digits (lane A then lane B). The sim asserts a little-endian platform at startup.
- Stream, in order, each section prefixed by a tag word and a word count:
  1. Header: tick, seed, entity layout version, data hash, reduced-detail flag, focus
     rectangle (ADR-004). The speed level itself is worker pacing, not sim state, so 1× and 3×
     hash identically.
  2. Entity store: `hwm`, then every column in registry order (ADR-003), bytes `[0, hwm·size)`
     zero-padded to 4. Freed slots are zeroed, so dead slots hash deterministically.
  3. World: food piles in index order.
  4. Field chunks in ascending key: key (2 words), last-update tick, 4,096 float32 bit patterns.
  5. Colony tables and later sections, appended by later ADRs (appending changes hashes; bump
     the layout version).
- Not hashed: derived structures (spatial hash, scratch columns, renderer dirty marks) and
  intents not yet applied (they are input; a replay may preload the whole log).
- Hashing is read-only: it never flushes lazy evaporation or touches a chunk.
- Frequency: every `HASH_INTERVAL_TICKS = 100` (written as log checkpoints, ADR-004), at save,
  after load, and at replay end. Debug bisect mode hashes the sections each phase writes, after
  every phase.

## Consequences / open points

1. The lint rule must also cover `packages/protocol` code that the sim imports.
2. Lazy evaporation saves little while diffusion touches every active chunk every 5 ticks.
   Decided: all allocated chunks are active in M0. A later "dormant chunk" optimisation changes
   hashes and needs a layout version bump.
3. Diffusion conserves mass only up to float32 rounding; the M0.5 test asserts relative drift
   < 1e-4 over 1,000 passes, not exact equality.
4. Sensing reads `value · K_SMALL[Δt]` without writing back. Chunks are flushed only at deposit
   and diffusion, so the touch pattern is deterministic.
5. 32-bit seeds suffice for M0. Daily seeds (1.2) may need 64 bits: add a word to the key then.

## Addendum 2026-11-28: as built

Checked against main `5436f27`. The original text above is not changed; where the two disagree,
this addendum wins.

1. **Lint.** `eslint.config.js` enforces the §2 allow-list. Commit `f07e720` added three bans:
   bare `sort()` (no comparator), computed `sort`, and `toString(radix)` on non-integers.
   CLAUDE.md lists the full set. Per Consequence 1, the rule also covers the pure part of
   `packages/protocol`. The Atomics code lives in the separate subpath
   `@formicarium/protocol/bridge` (`snapshot-bridge.ts`), which `sim` never imports.
2. **`Map` and `Set` wording relaxed.** ECMA-262 specifies insertion order for `Map` and `Set`
   iteration, so that order is deterministic in every engine. The ban in §2 therefore stays only
   for **tick paths in `sim`**, for two reasons that are not about engines:
   - they allocate;
   - their insertion order would be hidden state that saves (ADR-007) would have to reproduce.

   They are allowed in init code, in hosts and in tools. Example: the worker's field streamer
   uses a `Map` and a `Set` for its "last sent" bookkeeping, which is not sim state. Sim tick code
   uses neither today.
3. **Heading convention verified.** 0 = +x (east) and 16,384 = +y (south). Positive turns are
   therefore clockwise on screen. `packages/sim/src/detmath/angle.ts` and the Pixi rotation test
   in `packages/app/src/worker/real-backend.test.ts` (+y = π/2) confirm it.
4. **Diffusion details** (`packages/sim/src/fields.ts`):
   - **No mass lost at chunk edges.** Before each pass, `#allocateBorderNeighbours` allocates a
     missing W/E/N/S neighbour chunk wherever a border cell holds at least `floor / D`. So mass
     is not lost at chunk edges, except when the chunk cap is reached; growth then stops without
     being counted.
   - **Two floors.** The cell floor (`floorUnits`: values below it become exactly 0) and the
     chunk-free floor (`chunkFreeSumUnits`: a chunk whose sum falls below it is freed) are
     separate tunables.
   - **Row extents.** Each pass diffuses only the non-zero extent of each row. This was proven
     identical to the full stencil (commit `bca1a31`; a non-dyadic reference test in `2b00d68`).
   - **Deferred deposits.** Agent deposits are queued (`queueDeposit`; the chunk is allocated at
     queue time, so allocation order follows slot order) and applied at the next diffusion tick
     (`tick % 5 === 0`). Sensing therefore sees an agent's deposit up to 4 ticks late. The
     pending queue is part of the hash. Brush deposits are applied immediately.
5. **State hash as built.**
   - Sections (`HashTag`): HEADER 1 (10 words, as in §7 item 1), ENTITIES 2, WORLD 3, FIELDS 4,
     COLONY 5.
   - FIELDS writes the chunk count, the dropped-deposit count, the pending count, then per chunk
     its key (low and high words), last update tick and 4,096 cells, then per pending deposit its
     key (low and high), cell and amount bits.
   - ADR-008 §j adds NESTS 6 and EVENTS 7, and extends WORLD, COLONY and ENTITIES.
6. **Fixed-point formats in M1.** ADR-005 §6 and ADR-008 §a and §e settle what §1 left open:
   - stimuli and thresholds are Q8 (confirmed);
   - energy is Int32 ng of sucrose equivalent and protein Int32 ng of dry prey;
   - colony stores and pile stocks are **Amount64**: a `Float64Array` element that only ever
     holds an exact integer below 2^53, changed only by adding or subtracting Int32-range
     integers, and hashed as two words. This is the same technique as the chunk keys;
   - per-tick hazards are Q32 probabilities;
   - fractional per-visit costs use **stochastic rounding** with a counter-based draw. This is
     deterministic and unbiased.
