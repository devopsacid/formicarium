# ADR-012: Terrain, environments and the 3D view

- Status: **Accepted** (2026-12-10). The owner answered §13 on 2026-12-10; the answers, the
  working defaults and the gap decisions are in the addendum "owner answers to §13" at the end,
  which wins where it and the body differ. *Formica* (E3) is still open.
- Date: 2026-12-10
- Numbering: ADR-010 stays reserved for aggregate populations (ADR-009 §7.3).
- Governs: the environments milestone **ENV** (new, placed after the M2 exit gate, see §11),
  in `packages/data`, `sim`, `protocol`, `app`, `render`, a new package `render3d`, `ui`, `tools`
  and `e2e`. Content comes from `docs/design/environments.md` (lane ENV-C).
- Owner decisions (2026-12-10, binding):
  - **W1.** "3D maps where we can run simulations" means a **3D view**. The sim stays the
    layered 2.5D grid: a top-down surface layer plus side-section nest layers (ADR-006). It stays
    deterministic at 20,000 ants. There is no voxel sim.
  - **W2.** There are four environments where ants live:
    - temperate garden or meadow (*Lasius niger*);
    - forest floor (*Formica*);
    - dry steppe or desert (*Messor*);
    - urban or indoor (*Linepithema humile*).
- Supersedes: the spec's v1 non-goal "3D rendering" (`docs/spec.md` §1) for the view only. The
  spec doc is owner-edited (§13 E7).
- Sources:
  - `docs/spec.md`:
    - §3: surface 2D grid in 64 × 64 chunks; the underground cross-section and why it is not
      3D; the biomes table; environment fields; weather;
    - §11: views, LOD by zoom, tools, touch input;
    - §12: stack, PixiJS 8, Worker, `SharedArrayBuffer`;
    - §13: tick order, environment slow tick every 50 ticks, budgets (20,000 ants, ≤ 25 ms tick,
      60 fps, ≤ 600 MB, ≤ 15 MB first load), "sparse chunk tables for terrain deltas" in saves.
  - ADR-001 (100 ms tick, the 50-tick environment cadence), ADR-002 (integer maths, allowed
    `Math`, murmur3 RNG, hash), ADR-003 (layers, scheduler, reduced detail, `isFar`), ADR-004
    (messages, snapshot slots, field chunks, `focus` intent, the version rule) with all addenda,
    ADR-005 (data kinds, unit suffixes, canonical data hash §8), ADR-006 (soil planes, section
    axis §2, entrances §5, sweep §6.1, flooding §9.2, climate §10.2, `soil` message §11.2, hash
    sections §12), ADR-007 (`StateSection`, derived rebuilt after load, refuse on version or data
    hash), ADR-008 (X1 budget and its addenda), ADR-009 (biome file §5.1, composition §5.3, owner
    addendum: roster after M5, O3 biomes), ADR-011 (conditional data hashing, the style of the
    gates).
  - `docs/implementation-plan.md`: M2 status (M2-E next), M3.1–M3.3 and M3.10, M5.1 (indoor),
    M5.10 (art pass), MS and §9.
  - Code at main `20383ca`:
    - `packages/sim/src/{sim,ants,fields,soil,events,rng,world,scenario}.ts`. The surface move
      branch of `AntSystem.#move` reflects at the world edge. `HashTag` holds 1–7 and 11;
      sections 9, 10, 12 and 16 are taken by DEATH, ALLOC, FOUNDING and WAR. `SystemId` is used
      up to 29;
    - `packages/data/src/canonical.ts`: `war` and `materials` are hashed only by scenarios that
      use them;
    - `packages/protocol/src/versions.ts`: protocol 5, snapshot layout 5, input log 5, entity
      layout 3;
    - `packages/render` (PixiJS `8.23.0`, `renderer.ts`, `gestures.ts`, `soil-store.ts`) and
      `packages/app/src/main.ts`, which drives the concrete `Renderer` class.
  - npm registry, read 2026-12-10:
    - `three` 0.187.0, published 2026-10-30, about 21 MB unpacked;
    - `@babylonjs/core` 9.39.0, about 75 MB unpacked;
    - `pixi3d` 2.5.0, last published 2023-12-17 and built against `pixi.js` ^6.5.
- Values: this ADR fixes structure, formats, rules, budgets and ownership. Numbers are either
  format constants, *tuning* (design values in data) or *des* (placeholders that ENV-C replaces
  in `docs/design/environments.md`). **It invents no biology.**

---

## Summary of decisions

| # | Decision |
| --- | --- |
| 1 | **Terrain lives on the field grid.** The surface gets a terrain grid of 2 cm cells (the pheromone field cell, `x >> 9`) in 64 × 64 chunks of 128 cm (the field chunk, `x >> 15`). It has three **static** planes and one **water** plane. The static planes are height (Uint16, ¼ mm), feature kind (Uint8) and slope (two Int8 planes). The water plane (Uint16 depth) sits on a coarse **environment grid** of 16 cm cells, the coarse grid of plan §3 item 3 that M3.1 reuses. |
| 2 | **Static planes are a pure function of seed and biome.** They are generated at load with integer maths and counter-based draws, never change in the tick, are not saved, and are hashed as one constant two-word digest. Only the water plane and its ledger are tick state. Edits to terrain (M5 humans, mounds as height) are left for a later sparse delta table (spec §13). |
| 3 | **Sim rules stay minimal and cheap.** On the surface layer: a speed factor per feature kind, a speed factor by uphill grade along the heading (a lookup), blocking feature kinds handled by a swept cell test (the ADR-006 §6.1 rule at 2 cm), water that runs to low cells on the 50-tick environment cadence, wading and blocking by water depth, drowning in deep water (the existing cause DROWNING 5), and no pheromone deposit on water. Shade and heat are derived static planes that M3.1 will read; they have no sim effect before M3.1. No allocation in the tick; every branch is skipped when the scenario has no terrain. |
| 4 | **Nest coupling.** Entrances and nest sites must be on a feature kind with `nestSiteFlag`. A section column whose surface point (ADR-006 §2 axis map) is STONE or PAVING gets a stone cap in its top rows (spec §3: warm stones over brood chambers). The soil profile moves into the biome file. A puddle over an open entrance counts as rain for that nest's perched-water rule (ADR-006 §9.2). The section ground line stays flat. |
| 5 | **Environment = biome file.** This ADR pulls forward the biome data kind of ADR-009 §5.1 (`biomes/<id>.json`, `schemaVersion` 1) and extends it with `terrain`, `soil`, `climate`, `rain`, `light` and reserved `predators` blocks. A new kind `surfaces.json` lists the feature kinds; their ids are fixed forever. The four biomes are `garden`, `forest_floor`, `steppe` and `urban`. Named scenarios `env-*` reference a biome. `hashedDataFor` adds `biome` and `surfaces` only for those scenarios, so **no legacy hash moves**. |
| 6 | **3D view with three.js** (`WebGLRenderer`, WebGL2), in a new package `packages/render3d`. It is lazy-loaded on first use, exact-pinned and CSP-clean. A spike gates it first. The 2D Pixi renderer stays the **default and the fallback** on every device. Both renderers implement one `ViewRenderer` interface that `main.ts` drives. Only one renders at a time. |
| 7 | **3D scene.** Terrain tiles are one shared grid mesh per LOD level, displaced in the vertex shader from a world height texture. The pheromone overlay and the feature colours are world textures on the same 2 cm grid. Props (stones, logs, plants, walls) are drawn as instances from the terrain object list. Ants are one instanced draw, their z sampled from the same height texture. LOD bands: mesh ants, billboard ants, then the density heat. The nest is a cut-away vertical slice along the section axis, built from the existing `soil` stream. The orbit camera has touch gestures. Picking casts a ray onto the height field or the slice plane and then reuses the 2D hit test. Tools send the same intents as in 2D. |
| 8 | **Protocol.** `PROTOCOL_VERSION` 5 → 6 adds a `terrain` message (static chunks plus the object list, sent once after `ready` and after `loaded`) and a `water` message (the environment-grid depths, at most 2 Hz while they change). The snapshot layout (5), the input log (5) and the entity layout (3) are **unchanged**. The worker encodes; the main thread builds meshes and textures. There is no render worker in ENV. |
| 9 | **Budgets.** Sim: `bench-20k-terrain` at most **+0.5 ms mean** over `bench-20k-living` (paired), worst rain tick at most +1 ms, generation at most 300 ms for a 30 m world. Render: 3D at most 8 ms CPU per frame at 20,000 ants on the reference laptop. The 3D chunk is at most 250 KB gzip and is not in the main entry. Memory: sim terrain at most 12 MB at 30 m; GPU at most 150 MB on the medium preset. |
| 10 | **Lanes.** ENV-C (numbers) and R3D-S (spike) start now; P3 and D-ENV after the M2 exit gate; then S-TER, W-TER, R2D-TER and R3D; then UI-3D and ART; then E-ENV. The sim part (P3, D-ENV, S-TER) lands **before M3.1–M3.3**, which build on it. The client 3D lanes run in parallel with M3. Species pairing (*Messor*, *Linepithema*) stays with MS after M5. *Formica* needs a roster decision (§13). |

---

## 1. Context and options

The surface today is a flat rectangle (`WorldTables.widthPu × heightPu`). Ants reflect at its
edge, and the only things on it are piles and entrances. The nest is a side section per nest row
(ADR-006). The renderer is PixiJS 8, which draws 2D sprites and textures. The owner wants (W1) to
see the colony in 3D and (W2) four distinct places for ants to live. W1 rules out a voxel sim.
Spec §3 explains why the underground is a cross-section, and ADR-006 §1 rejected 3D voxels at
about 100 × the memory. 20,000 ants and cross-browser determinism (ADR-002) stay binding.

**What "terrain" is in the sim:**

- (A) a height map plus feature kinds on the surface grid, affecting speed, blocking and water;
- (B) a 3D voxel surface layer;
- (C) render-only decoration with no sim effect.

(B) contradicts W1. (C) gives four biomes that play the same, so "environments where ants live"
would be paint only. **(A)**, with effects kept to cheap per-step lookups.

**Resolution of the terrain grid:**

- (a) 1 cm, the nest and spec §3 surface cell;
- (b) 2 cm, the pheromone field cell;
- (c) 16 cm, the coarse environment grid.

(a) costs 4 × the memory of (b): 9 M cells at 30 m. Its lookups also do not line up with the
field grid the overlay already draws. (c) cannot show a stone or a crack. **(b)**:

- a terrain cell is a field cell, so `x >> 9` and the chunk key space are shared;
- one texture texel serves the terrain, the overlay and the ants;
- the 3D view gets one-to-one alignment for free.

Water, shade and heat vary slowly, so they live on **(c)**.

**Static or mutable terrain:**

- (i) every plane is hashed and saved state;
- (ii) static planes are generated from seed plus data, and only water is state.

(i) adds about 7 MB to every save at 30 m and hashes it every 100 ticks for nothing, because
nothing in ENV changes height or features. **(ii)**: the static planes are rebuilt at load. A
digest in the hash proves the generator gives the same planes in every engine. A later
milestone that edits terrain adds a sparse delta section (spec §13 "terrain deltas").

**3D technology** (constraints: strict CSP without `unsafe-eval` (ADR-004 addendum §1 item 3);
first load ≤ 15 MB; phones and tablets (`docs/design/ux-mobile.md`); software GL on CI and on
this host; no WebGL in Firefox on this host; 20,000 ants):

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| three.js 0.187 (`WebGLRenderer`) | Mature; `InstancedMesh` and `InstancedBufferGeometry`; custom GLSL3 `ShaderMaterial`; tree-shakable ES modules; small core; runs on WebGL2, including software GL | A second GL context next to Pixi (only one renders at a time); the CSP and bundle size must be proven | **Chosen**, subject to the spike gate (§6.1) |
| three.js `WebGPURenderer` | WebGPU with a WebGL2 fallback | WebGPU is missing in Firefox stable and on the software-GL hosts; a second shader path (TSL) to test | Not in ENV; reconsider after the art pass |
| Babylon.js 9.39 | Complete engine; thin instances; WebGPU | About 3.5 × three's unpacked size; more engine than we need; its own scene and input model next to ours | Rejected |
| PixiJS 3D (`pixi3d`) | Would share the Pixi app | Last published 2023-12, built for Pixi 6.5; no maintained 3D for Pixi 8 | Rejected |
| Raw WebGL2, or custom meshes inside Pixi 8's context | Smallest bundle; one context | We would own camera, depth, instancing, picking, LOD and context loss. Pixi's batcher and render groups are not built for a perspective depth scene | Rejected for ENV; it stays the fallback plan if the spike fails the bundle or CSP gate |
| WebGPU only | Compute shaders | No fallback on CI hosts or in Firefox | Rejected |

---

## 2. Terrain in the sim

### 2.1 Frames and units

- **Terrain cell** = field cell, 2 cm: `tx = x >> 9`, `ty = y >> 9` (pu, ADR-002 §1). **Terrain
  chunk** = field chunk, 64 × 64 cells: `cx = x >> 15`. Plane index `ty × Tw + tx`, where
  `Tw = ceil(worldWidthCm / 2)`. Planes are dense: every cell of the world is real terrain, so
  sparsity would save nothing (the ADR-006 §1 argument).
- **Environment cell** = 16 cm = 8 × 8 terrain cells: `ex = x >> 12`. Index `ey × Ew + ex`.
- **Height unit `hq`** = ¼ mm (Uint16, 0 … 16.38 m). The data suffix is `Mm` (ADR-005 §3); the
  converter writes `Math.round(mm × 4)` at init.
- **Grade unit**: `gradQ6` (Int8) = rise over run × 64, clamped to ±127 (about ±63°).
  Central difference over two cells (40 mm = 160 hq), rounded half up with exact integer
  division (ADR-002 §1): `d = h[+1] − h[−1]`, `g = clamp(Math.floor((4 × d + 5) / 10), −127, 127)`.
  At the world edge the one-sided difference is doubled.
- Positions stay 2D (`posX`, `posY` in pu). Height never enters the position columns. **z is a
  view attribute**: the renderers sample it, the sim does not store it per ant. Distance walked
  on a slope is not lengthened. The slope speed factor (§2.4) stands in for that.

### 2.2 Planes

| Plane | Grid | Type | Hashed | Saved | Meaning |
| --- | --- | --- | --- | --- | --- |
| `heightHq` | terrain | Uint16 | digest only | no (regenerated) | ground height at the cell centre |
| `feature` | terrain | Uint8 | digest only | no | feature kind id (§2.3) |
| `gradX`, `gradY` | terrain | Int8 | no (derived from height) | no | uphill grade per axis, `gradQ6` |
| `groundHq` | environment | Uint16 | no (derived) | no | mean `heightHq` of the 64 cells |
| `dominant` | environment | Uint8 | no (derived) | no | most common feature kind (lowest id on a tie) |
| `coverQ8`, `heatQ8` | environment | Uint8 | no (derived) | no | shade cover and surface heat offset class from the kinds' data, for M3.1 |
| `waterHq` | environment | Uint16 | **yes** | **yes** | water depth above `groundHq` |

Memory at the 4,096 cm generic log bound (2,048² terrain cells, 256² environment cells) is about
8 + 4 + 8 MB of terrain planes plus less than 1 MB of environment planes. At the spec's 30 m plot
it is about 11 MB; at today's 600 cm worlds, 0.5 MB. All of it is allocated at load.

### 2.3 Feature kinds (`surfaces.json`, ids fixed forever)

| Id | Kind | Walk | Blocks | Nest site | Cap material | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | BARE | 1 | | yes | | bare soil |
| 1 | SHORT_GRASS | *des* | | yes | | lawn and meadow turf |
| 2 | TALL_GRASS | *des* (slow) | | yes | | tufts; high cover |
| 3 | LEAF_LITTER | *des* (slow) | | yes | | forest floor; cover; humid |
| 4 | NEEDLE_LITTER | *des* | | yes | | conifer floor (*Formica* mounds, later) |
| 5 | MOSS | *des* | | yes | | humid |
| 6 | STONE | *des* | | no | STONE | raises height (dome); heat store |
| 7 | GRAVEL | *des* | | yes | | |
| 8 | SAND | *des* | | yes | | steppe and desert; hot |
| 9 | LOG | *des* | | no | | deadwood; raises height (cylinder); cover |
| 10 | ROOT | *des* | | no | | surface root; raises height a little |
| 11 | PLANT | *des* (slow) | | yes | | herb or shrub base; cover. Climbing waits for M3.4 (§13 E9) |
| 12 | PAVING | *des* (fast) | | no | STONE | slab; hot; water runs off |
| 13 | CRACK | *des* | | yes | | joint between slabs; soil below |
| 14 | WALL | — | **yes** | no | | building wall, kerb face |
| 15 | FLOOR | *des* (fast) | | no | | indoor tile or boards (urban biome) |
| 16 | WATER | — | **yes** | no | | permanent pond or puddle bed; the ground is lowered and filled at load |
| 17 | DRY_CRUST | *des* | | yes | | steppe crust; slow infiltration |
| 18 | TRUNK | — | **yes** | no | | living tree trunk; no height in the sim plane, visual height from the object list (addendum 2026-12-10, G1) |
| 19–63 | reserved | | | | | |

Per-kind fields in `surfaces.json` (`schemaVersion` 1; values from ENV-C):

- `walkSpeedFraction` (→ Q8);
- `blocksFlag`, `nestSiteFlag`;
- `capMaterial` (an ADR-006 §3.1 material id or none) and `capDepthCm`;
- `coverFraction` and `heatOffsetC` (read by M3.1);
- `infiltrationMmPerGameHour`;
- `heightProfile` (`none`, `dome`, `cylinder`), with heights given per placement rule.

Walk factors on natural substrates are `x-sourced` where a source exists; the rest are design
values (ADR-005 §1).

### 2.4 Sim rules

All rules apply to **layer 0 only**, and only when the scenario has terrain. The `TerrainView`
pointer is hoisted per system run (`null` means a legacy scenario, and every branch below is
skipped).

1. **Speed** (movement phase, `AntSystem.#move` surface branch, after the crowd factor):
   ```ts
   const c = (y >> 9) * Tw + (x >> 9);
   s = (s * walkQ8[feature[c]]) >> 8;
   const g = (gradX[c] * COS_Q14[h >>> 4] + gradY[c] * COS_Q14[((h >>> 4) - 1024) & 4095]) >> 14; // gradQ6 along heading
   s = (s * slopeSpeedQ8[clamp(g + 128, 0, 255)]) >> 8;     // 256-entry table from data
   ```
   That is 4 byte reads, 2 table reads and 3 multiplies per surface mover per step.
   `slopeSpeedQ8` is built at init from `tuning.terrain.slopeSpeed` (uphill and downhill
   breakpoints, *des*, ENV-C).
2. **Blocking.** If the scenario has any blocking cell (a flag computed at generation), a step
   that crosses a terrain-cell boundary walks the crossed cells by integer DDA. It stops at the
   first blocked cell, at the last free cell's edge, and reflects the heading on the blocked axis
   (both axes at a corner). This is the ADR-006 §6.1 contract (`p5` scratch array, no
   allocation), implemented as `terrain.sweep(p)`. At 3 cm/s a step is 0.3 cm, so about one step
   in seven crosses a boundary. Water deeper than `waterBlockDepthHq` counts as blocked for
   entry.
3. **Water.** `waterDepthAt(c) = max(0, groundHq[e] + waterHq[e] − heightHq[c])`. Water
   therefore fills the low cells of an environment cell first, and shorelines follow the fine
   height map.
   - Depth > 0 and < `waterBlockDepthHq`: speed × `wadeSpeedQ8`.
   - An ant already in deeper water (it was caught by rising water) takes
     `surfaceDrownHazardPerGameHour` at each physiology visit (cause DROWNING 5, *des*).
   - All water reads are skipped while `wetCellCount === 0`. That counter is kept by the runoff
     pass. In dry weather the cost is zero.
4. **Pheromone.** A deposit queued by an ant on a cell with water depth > 0 is dropped and
   counted (a new counter in the TERRAIN section, not the field section). The check is at the
   `queueDeposit` call site in `ants.ts`, so `fields.ts` is not touched. Brushes are unchanged.
   Rain washing of trails stays M3.2 ("rain multiplies surface evaporation by 10").
5. **Runoff** (environment phase, once per environment period `envPeriodTicks` (50) at the
   fixed offset `tick % 50 === 25`; all cells in one pass, from a frozen copy):
   - **Rain in.** While the EVENTS rain state is active, every cell gains `rainHq` per cadence,
     from `biome.rain.mmPerGameHourAtFull × intensity`, converted at init. Paving and crust shed
     water because they infiltrate little (below), so their water flows on to the low cells.
   - **Flow.** From a frozen copy of the levels `L = groundHq + waterHq`, in row-major order,
     neighbours in the order W, E, N, S. For each neighbour `n` with `L[n] < L[c]`:
     `t = min(waterFrozen[c] >> 2, ((L[c] − L[n]) * flowQ8) >> 10)`; `out[c] −= t`;
     `out[n] += t`. Each cell sends at most its frozen depth, so no depth goes negative. Every
     transfer is an integer, so **water is conserved exactly**.
   - **Out.** Infiltration `min(water, infilHq[dominant])`; at the world edge, outflow only when
     `biome.rain.edgeDrainFlag`. Evaporation by sun and heat waits for M3.1 (a single constant
     `evapHq` until then, *des*).
   - **Ledger** (Amount64, ADR-002 addendum item 6): rained, infiltrated, drained, evaporated.
     Invariant test: `Σ water + out = in` exactly, at every checkpoint.
   - Cost: about 1,400 cells at 600 cm and 35,000 at 30 m, once per 50 ticks.
6. **Shade and heat.** `coverQ8` and `heatQ8` are derived at load and have no effect before
   M3.1. M3.1's surface temperature is `Tair(day, season) + heatOffset(heatQ8) −
   shade(coverQ8)`. That replaces the scenario constant `Tsurf` of ADR-006 §10.2 for the nest
   anchored there.
7. **Odour.** No other pheromone or odour effect in ENV. Per-cell evaporation classes would break
   lazy per-chunk evaporation (ADR-002 §4). If ever needed, they go per chunk with a layout bump.

### 2.5 Nests on terrain

- **Sites.** `nestSite` validation (`validate-intent.ts`) and the founding site of ADR-006 §8
  refuse a point whose feature kind lacks `nestSiteFlag`, or whose water depth is > 0 at the
  intent's apply tick. The refusal reason is `site: surface`. Pile rules and the entrance
  placement of `composeScenario` (ADR-009 §5.3) redraw such points (up to 8 draws, then the first
  free cell in scan order).
- **Soil profile per biome.** The scenario `soil` block of ADR-006 §3.3 moves into
  `biome.soil` with the same shape. A scenario with a biome reads it from there. Legacy scenarios
  keep their own block.
- **Stone cap.** When a nest row's section is filled (ADR-006 §3.3, at row activation), each
  column `cx` maps to its surface point by the section axis (ADR-006 §2). If the feature kind
  there has a `capMaterial`, rows `0 … capDepthCm − 1` of that column become that material. The
  cap is STONE for STONE and PAVING. It is not diggable, it anchors ceiling runs (ADR-006 §9.1),
  and `stoneBonus` (ADR-006 §10.2) applies. These are the spec's "warm stones for brood
  chambers". It is a deterministic generation step; no tick work.
- **Ground line.** The section ground line stays flat at `cy = 0` (ADR-006 §2). The renderers
  place it at `heightHq` of the nest anchor. Mound cells stay in the section headroom (ADR-006
  §7.2). In 3D they are drawn as a bump at the entrance from the entrance record's `moundCells`
  (world objects format 4). The sim height plane does not change.
- **Puddled entrance.** An open entrance whose terrain cell has water depth >
  `entranceFloodDepthHq` wets its nest as rain does (ADR-006 §9.2). In the M2-G code the perched
  water is a pure function of the rain's start and end ticks (`WaterSystem.pondLevelRows`, which today is per run, not per nest). So the
  TERRAIN section keeps, per entrance row, the tick its puddle formed and the tick it drained
  (0 = none). S-TER makes it per nest row: for that nest it uses the later of the rain and puddle intervals.
  This is a small hook in `water.ts` and adds 2 words per entrance row to TERRAIN.

### 2.6 Generation (load time, deterministic)

Runs once in the scenario installer before tick 0. It may allocate (it is not in the tick) and
uses integer maths only. Draws are `rand(seed, WORLDGEN, 0, TERRAIN_KEY + stage × 2^24 + index,
draw)`, with `TERRAIN_KEY = 0x40000000`. This range cannot meet soil's `row × 65,536 + k` (rows
≤ 16) or ADR-009's pile keys. Stages in a fixed order:

1. **Relief.** Up to 4 octaves of lattice value noise. Lattice spacing is
   `octave.wavelengthCm / 2` cells; lattice values are draws scaled to `±amplitudeMm`.
   Interpolation is bilinear with the integer smoothstep `s(t) = (t × t × (3 × 256 − 2 × t)) >>
   16` for `t` in 0..256 (exact integers, no table). Sum the octaves plus `baseMm`.
2. **Basins.** `count` hollows with radius and depth from draws, subtracting a dome profile
   (integer square root, ADR-002 §1).
3. **Placement rules**, in file order. Each rule writes its kind to cells. A later rule
   overwrites only the kinds in its `over` list. Modes:
   - `noise`: threshold on a separate noise octave, with a cover fraction;
   - `scatter`: discs, logs as capsules, plants as points, with a count per m² and size ranges;
   - `rect`: paving areas, rooms, regions of ADR-009 §5.1;
   - `line`: walls with door gaps;
   - `joints`: CRACK lines on a paving grid.
   Kinds with a height profile raise `heightHq`. Each scatter and wall placement is also
   appended to the **object list**, which the renderers draw (§4.4):
   `kind, x, y, x2, y2, radiusPu, heightHq, variant` (variant = draw & 255). At most
   `MAX_TERRAIN_OBJECTS` = 4,096.
4. **Water bodies.** WATER cells are lowered by `pondDepthMm`. Their environment cells start
   filled to the rim, so the initial water is in the ledger as "in".
5. **Derived planes**: gradients, `groundHq`, `dominant`, cover and heat, the blocking flag, then
   the **static digest**: murmur3 lanes A and B (ADR-002 §7 seeds) over `heightHq` and `feature`
   in index order.

Budget: at most 300 ms for a 30 m world and at most 50 ms for 600 cm in Node (§7).

### 2.7 Hash and save

- New section **TERRAIN, tag 13** (free; tag 8 stays unused per ADR-008). It is registered only
  for scenarios with a biome. Section version 1. Words:
  - format 1, `Tw`, `Th`, `Ew`, `Eh`;
  - static digest A, B;
  - `wetCellCount`;
  - the ledger (4 × Amount64 = 8 words);
  - the dropped-deposit count;
  - the puddle start and end ticks per entrance row (§2.5), 2 × 64 words;
  - `waterHq` packed two per word, row-major.

  That is about 18,000 words at 30 m and 600 words at 600 cm, every 100 ticks.
- **Save** (ADR-007 §2.1): `read` restores the water plane, ledger and counters, and checks that
  the digest equals the digest of the planes regenerated at construction. A mismatch is reported
  as `corrupt` with tag 13. The static planes are derived state in the ADR-007 §2.2 sense.
- **No new `SystemId` for draws.** Generation uses WORLDGEN 11. Runoff draws nothing. If M3.2
  needs runoff draws, it takes `SystemId` 30 (next free).
- **No new entity column.** `SIM_ENTITY_LAYOUT_VERSION` stays 3.

---

## 3. Environments: the biome file

### 3.1 Kind and files

The biome kind of ADR-009 §5.1 is built now, in lane D-ENV, instead of in MS's D1. Files are
`packages/data/src/biomes/<id>.json` with schema `packages/data/schema/biome.schema.json`,
`schemaVersion` 1. Sources are required for numbers that describe nature (`x-sourced`: climate,
rain, groundwater, and soil bands where measured). Generator parameters are design values.

| Block | Fields | Read in ENV |
| --- | --- | --- |
| identity | `id`, `status` (`playable`, `placeholder`), `release` | yes |
| `world` | `worldWidthCm`, `worldHeightCm` (≤ 4,096, the generic log bound, ADR-004 addendum), `entrance { xFraction, yFraction }` | yes |
| `terrain` | `relief { baseMm, octaves[≤ 4] { wavelengthCm, amplitudeMm } }`, `basins { count, radiusMinCm, radiusMaxCm, depthMm }`, `rules[]` (§2.6: `kind`, `mode`, `over[]`, `coverFraction`, `perSquareMetreCount`, size and height ranges, `region`), `pondDepthMm` | yes |
| `regions` | named rectangles in world fractions (ADR-009 §5.1) | yes |
| `soil` | the ADR-006 §3.3 block (bands, stones, roots, `groundwaterDepthCm`, `moistureBaseFraction`) | yes (replaces the scenario block) |
| `climate` | `temperatureC` (constant until M3.1; replaces `m1TemperatureC` for biome scenarios), `dayAmplitudeC`, `dayPeakHour`, `seasonAmplitudeC`, `humidityFraction` | only `temperatureC`; the rest are validated and stored for M3.1 |
| `rain` | `mmPerGameHourAtFull`, `edgeDrainFlag`, `defaultEvents[]` (rain events of the scenario event shape, used by `env-*` scenarios until M3.2 weather) | yes |
| `light` | `canopyShadeFraction`, `nightFraction` | stored for M3.1 (the 3D view reads the biome id only) |
| `pileRules` | ADR-009 §5.1 | yes (for `env-*` scenarios) |
| `predators` | `[{ animal, densityPerSquareMetre }]` | reserved, validated against nothing until M3.5 |

`surfaces.json` (§2.3) is a separate kind: one file shared by all biomes.

### 3.2 The four biomes

| Id | Owner name | Species pairing | Terrain character (ENV-C sets the numbers) | Status |
| --- | --- | --- | --- | --- |
| `garden` | temperate garden or meadow | *Lasius niger* (MVP species) | gentle relief; turf with tall-grass tufts; stones; a paving strip with cracks; one pond edge; occasional rain | playable in ENV |
| `forest_floor` | forest floor | *Formica* (species to be chosen, §13 E3) | stronger relief; leaf and needle litter; logs and surface roots; moss; canopy shade; humid; soil with roots | playable in ENV with *L. niger* until a *Formica* species exists |
| `steppe` | dry steppe or desert | *Messor structor* (MS) | flat to rolling; sand and dry crust; sparse grass tufts and stones; rare intense rain with fast run-off; deep groundwater | playable in ENV with *L. niger*; *Messor*'s default biome at MS |
| `urban` | urban or indoor | *Linepithema humile* (MS) | patio paving with crack joints; planters of soil; kerbs; a house wall with gaps; a kitchen floor region (FLOOR bounded by WALL with a door gap) on layer 0 | playable in ENV with *L. niger*; *Linepithema*'s default biome at MS |

- **ADR-009 reconciliation** (the owner confirms in §13 E5):
  - `urban` replaces `garden_warm`, which ADR-009 §5.1 described as "Mediterranean or urban
    paving variant for *Linepithema*". Its 26 °C (ADR-009 addendum, `abril2010`) moves to
    `urban.climate.temperatureC`;
  - `steppe` becomes *Messor*'s first biome, with `garden` second;
  - `arid_saltpan` (*Cataglyphis*) and `rainforest` (*Atta*, *Eciton*) stay placeholders.
- **Indoor.** The kitchen region is surface layer 0 with FLOOR and WALL kinds. The real indoor
  layer 1 (ADR-003 column 7, spec §3, M5.1) is not used in ENV (§13 E6).
- **World size.** ENV biomes are at most 1,200 × 1,200 cm (*des*). M3.3 grows `garden` to the
  spec's 30 × 30 m with the same generator.

### 3.3 Scenarios, composition and hashes

- **Named scenarios** `env-garden`, `env-forest`, `env-steppe` and `env-urban`, plus
  `bench-20k-terrain` (20,000 adults in `garden` with a rain event) and `env-golden` (a small
  `garden` run for the golden log). They live in `packages/data/src/scenarios-env.json`. Each has
  `biome: "<id>"` and an *L. niger* living colony (the `m1-colony` founders and nest template).
  The scenario's `world`, `soil` and temperature come from the biome. The `start` and composer
  of ADR-009 §5.2–5.3 stay MS work. When the composer lands, it reads the same biome files, and
  a `GameSetup` with `biome` replaces the `env-*` names.
- **Data hash** (`canonical.ts`, the pattern of `war` and `materials`): `hashedDataFor` adds
  `biome: <the scenario's biome file>` and `surfaces: …` **only** when `scenario.biome` is set.
  Every legacy scenario's canonical JSON is byte-identical, so the trail-toy, war-duel,
  m1-colony and m2-nest golden hashes **must not move**; a move is a bug.
- **Client tables.** `scenario-table.ts` gains the `env-*` rows (capacity), checked by the
  existing drift test. A `biome-table.ts` (ADR-009 §6.2) holds `id` and `status` for the World
  dialog's labels.
- **Versioning.** A biome or surfaces shape change bumps that file's `schemaVersion` (ADR-005
  §9). Value changes move the data hash of `env-*` runs only.

---

## 4. The 3D view

### 4.1 Package and coexistence

- **New package `packages/render3d`.**
  - Depends on `three` (exact pin, recorded in `docs/dependencies.md`), on `@formicarium/protocol`,
    and on `@formicarium/render` for pure helpers only: interpolation, hit test, colony palette,
    soil colours, canvas tokens, `Gestures`, `SoilStore` and `DensityGrid`.
  - Never imports `sim` or `data`. The existing lint rule for the main thread covers it.
- **`ViewRenderer` interface** (`packages/render/src/view-renderer.ts`, types only). It is the
  subset of `Renderer` that `main.ts` and `tutorial-glue.ts` call today:
  - `canvas`, `camera`, `setViewListener`;
  - `panByPx`, `zoomAbout`, `resetView`, `fitContent`, `lookAt`, `setZoom`;
  - `setViewLayer`, `layerAtPoint`, `screenToWorld`, `visibleRect`, `setViewInsets`;
  - `setWorld`, `setSoil`, `setClimateMode`, `setLabels`, `addStrokePreview`;
  - the frame and snapshot entry points;
  - plus `setTerrain(TerrainReader)` and `setWater(WaterReader)` (new, both renderers) and
    `dispose()`.

  `Renderer` (2D) and `Renderer3D` both implement it.
- **One renderer active.** The toggle creates `Renderer3D` on first use (dynamic
  `import('@formicarium/render3d')`), stops the Pixi ticker and hides its canvas. Switching back
  disposes nothing for 60 s, so flipping is instant, then frees the 3D GPU resources. The camera
  carries over: the 2D centre and zoom map to the 3D target and distance at pitch 89°, and back.
- **Default and fallback.** 2D is the default on every device (§13 E1). 3D is opt-in and the
  choice is remembered in local settings. The app returns to 2D, with an i18n toast, when:
  - no WebGL2 context can be created (probed only when the user picks 3D);
  - the context is lost and not restored within 3 s;
  - render CPU p95 is over 33 ms for 5 s on the low preset.

  Firefox on this host has no WebGL, so the toggle shows as unavailable there. CI's Firefox runs
  the 3D suite.
- **Threads.** The main thread renders (ADR-004 §1). There is no OffscreenCanvas render worker
  in ENV:
  - gesture and tool arbitration, the DOM overlays and both bridge modes would need a second
    message path;
  - the per-frame CPU work is small (§7).

  Reconsider only if the 3D render budget fails on real devices.

### 4.2 Data on the main thread

| Data | Source | Main-thread form |
| --- | --- | --- |
| ant positions | snapshot slots, unchanged (`SnapshotView`, both bridge modes) | interpolated with `interpolateAnts`, packed into the instance buffer |
| height | `terrain` message | **one world texture**, `Tw × Th` ≤ 2,048² (the WebGL2 minimum `MAX_TEXTURE_SIZE`, which is exactly the 4,096 cm log bound at 2 cm): `R16F` in mm above the world minimum (filterable in every WebGL2), or `R32F` where `OES_texture_float_linear` exists; plus the `Uint16Array` for CPU ray marching |
| feature kinds | `terrain` | world texture `R8` (nearest), mapped to biome and theme colours in the shader |
| object list | `terrain` | prop instances (§4.4) |
| water | `water` | environment-grid texture `R16F` (≤ 256²), updated with `texSubImage2D` |
| pheromone overlay | `fields` message, unchanged | one world `R8` texture per streamed type; each chunk is a 64 × 64 sub-upload on the same grid |
| nest | `soil` message, unchanged (`SoilStore`) | slice textures (§4.6) |

The 2D renderer uses the same `terrain` and `water` data (lane R2D-TER): a hillshade plus a
feature-colour base texture per chunk under the overlay, and water as a tinted layer. The four
environments are therefore visible in 2D too.

### 4.3 Terrain mesh

- Terrain tiles are one chunk each (128 cm). They share one grid geometry per LOD level: 65²,
  33², 17² and 9² vertices, with skirts against cracks. Each tile is an instance with a chunk
  offset, and the vertex shader displaces z from the world height texture. CPU meshing is never
  needed, and a tile's LOD is picked per frame by distance to the camera (thresholds per quality
  preset).
- The fragment shader composes the feature colour (with a per-cell variant from a cheap hash of
  the cell index, for texture variety), a hillshade from the height texture's neighbours, the
  water tint where `groundHq + waterHq > height`, the pheromone overlay (the same
  `fieldBytesToRgba` mapping and alpha as 2D), and the density heat at far zoom.
- Frustum culling per tile on the CPU. Only chunks inside the world are drawn. The world edge
  gets a skirt wall in the theme's edge colour.

### 4.4 Props

- Props are instanced procedural geometry generated in code: no glTF loader and no asset
  pipeline (§13 E10).
  - STONE: an icosphere squashed to `heightHq` and `radiusPu`.
  - LOG: a capped cylinder between `(x, y)` and `(x2, y2)`.
  - ROOT: a thin tube.
  - TALL_GRASS and PLANT: crossed cards or blade clusters.
  - WALL: an extruded box with the door gaps cut.
  - Litter: decal noise in the terrain shader, not geometry.
- One `InstancedMesh` per prop kind. Every prop sits on the height texture (z sampled at its
  base). Density scales with the quality preset; the sim cells do not change.

### 4.5 Ants

- One instanced draw for all visible ants. Instance attributes:
  - `iPos` (vec2, cm, Float32);
  - `iHeading` (float);
  - `iStyle` (4 × Uint8 normalised: colony, visual code, size, carried).

  The vertex shader reads z from the height texture at `iPos` and tilts the ant to the local
  slope (two extra height taps).
- **LOD bands** (camera distance, thresholds per preset):
  - **near**: a low-poly ant mesh (at most about 120 triangles), carried item as a second small
    instanced mesh;
  - **mid**: a camera-facing billboard quad;
  - **far**: no ant instances; the `DensityGrid` heat per colony colour in the terrain shader
    (spec §11 LOD by zoom).
- **Culling and packing.** On the CPU, one pass over `[0, hwm)` keeps the ants whose layer is
  drawn and whose position is in the ground footprint (§4.7) and writes them into a preallocated
  `Float32Array` (16 bytes per ant, 320 KB at 20,000). The instance count is set to the number
  kept. The pass reuses its buffers and allocates nothing per frame.
- Nest-layer ants (layers 2…17) are placed on their nest slice (§4.6) through the section axis.

### 4.6 The nest in 3D

- Each active nest row is a **vertical slice** under its anchor along its section axis (ADR-006
  §2). Its top edge sits at the anchor's `heightHq`. It is textured from the `SoilStore` chunks
  of the `soil` stream: material, tags, marks and wet, with the `soil-colors.ts` mapping. Rooms
  are outlined from the room table.
- **Cut-away.** When a nest is selected (click an entrance, or Tab as in 2D), a clipping plane
  removes the terrain on the camera's side of the section plane, a soil-skin strip closes the
  cut, and the camera eases to face the slice. Unselected nests are drawn as faint outlines.
- Section point `(sx, sy)` maps to the world point `anchor + sx × axisDir`, with
  `z = groundZ − sy`. The inverse is used for picking.
- The 2D nest view stays the precise editing view. The 3D slice supports inspect, the blueprint
  tool and the climate overlay through the same intents.

### 4.7 Camera and controls

- **Orbit camera** around a ground target:
  - yaw is free;
  - pitch is clamped to 15°–89° (89° equals the 2D top-down view);
  - the distance runs from about 3 cm to "whole world in view";
  - near and far planes scale with the distance.

  The camera maths are pure and unit-tested (`camera3d.ts`).
- **Mouse:** left drag pans the ground (or uses the tool); right drag orbits; wheel zooms about
  the cursor's ground point. **Keys:** Q and E rotate, R and F tilt, Home resets.
- **Touch** (spec §11, `docs/design/ux-mobile.md`): one finger pans or uses the tool, with the
  existing slop and hold rules of `Gestures`. Two fingers: pinch zooms, twist rotates, and a
  parallel vertical drag tilts. `Gestures` gains the actions `rotate` and `tilt`; the 2D
  renderer ignores them. Every gesture has a visible fallback: on-screen rotate and tilt buttons
  in the view controls.
- **Focus intent** (ADR-003 §4, ADR-004 §7). The far zone is the chunk bounding box of the ground
  footprint. The footprint is the view frustum intersected with the ground plane at the target's
  height, clipped to a square of `FOCUS_MAX_CHUNKS` = 12 chunks around the target, so a view
  toward the horizon does not make the whole world "near". The format is unchanged; `focus` is
  logged as today, so replays stay exact at any camera.

### 4.8 Picking and tools

- **Ground ray.** The ray is marched over the CPU height copy in 2 cm steps, then refined by
  bisection to a `(x, y)` in cm. Ants are then picked with the existing 2D `hit-test.ts` around
  that point, with a radius from the projected pixel size. Ants stand on the ground, so this
  matches what is drawn.
- **Slice ray.** Ray-plane intersection with the selected nest's section plane gives a section
  cell. That feeds `inspectCell` and the blueprint tool.
- **Tools** send the same intents with the same quantisation as 2D: brush points in pu,
  `blueprint` cells, `nestSite` in surface pu. A stroke in 3D therefore writes the same log
  records as the same stroke in 2D, and the e2e test checks it. Brush previews are drawn as
  decals on the terrain.

### 4.9 Look, themes and quality

- Both themes (`docs/design/ux-direction.md`, owner decision: dark and light): the scene
  background, fog, ambient and sun light and the terrain palette come from the canvas tokens per
  theme (`tokens.ts`). Each biome has a palette per theme, set by ART (illustrator and
  ui-designer). Day and night lighting from sim time waits for M3.1.
- **Quality presets** (`low`, `medium`, `high`; the default is `medium`, or `low` on a coarse
  pointer):

  | Preset | Pixel-ratio cap | Ant mesh band | Props | Shadow |
  | --- | --- | --- | --- | --- |
  | low | 1 | none (billboards only) | ¼ density | none |
  | medium | 1.5 | near | ½ | none |
  | high | 2 | near and mid | full | one directional shadow map |

---

## 5. Protocol (`PROTOCOL_VERSION` 6)

| Item | Change |
| --- | --- |
| `PROTOCOL_VERSION` | 5 → **6** |
| `FromWorker` | `{ type: 'terrain'; buffer }` and `{ type: 'water'; tick; buffer }` |
| `ready` | optional `terrain?: boolean` (true when the run has a biome) |
| `SNAPSHOT_LAYOUT_VERSION` | stays **5** (no entity byte or aggregate word: z is derived on the main thread) |
| `INPUT_LOG_VERSION` | stays **5** (no new intent; `focus` is unchanged) |
| `ENTITY_LAYOUT_VERSION`, `SAVE_FORMAT_VERSION`, `WORLD_OBJECTS_FORMAT` | unchanged (3, 1, 4) |

**`terrain` message, format 1** (`packages/protocol/src/terrain.ts`, codec plus reader, fixture
`fixtures/terrain-v1/`). It is sent after `world` when `ready.terrain` is true, and again after
`loaded`, in messages of at most 64 chunks:

```
Int32 header (16 words): [format 1, biomeIndex, Tw, Th, Ew, Eh, cellPu 512, envCells 8,
                          chunkCount, objectCount, partIndex, partCount, digestA, digestB, 0, 0]
per chunk:   i32 cx, i32 cy, then Uint16[4096] heightHq, then Uint8[4096] feature (row-major)
objects:     (in the last part only) per object 8 × i32: kind, x, y, x2, y2, radiusPu, heightHq, variant
```

`biomeIndex` indexes a protocol list of biome ids (`BIOME_IDS`: `garden` 0, `forest_floor` 1,
`steppe` 2, `urban` 3; indices fixed forever), so the main thread picks palettes without
importing `data`. The drift test compares it with the data's biome files.

**`water` message, format 1:** `[format 1, Ew, Eh, wetCellCount]`, then `Uint16[Ew × Eh]`. It is
sent at most at 2 Hz and only when the plane changed since the last send (a generation counter
in the TERRAIN state). It is also sent once after `terrain`. That is 2.8 KB at 600 cm and 70 KB at
30 m.

- The encoders live in the worker (`packages/app/src/worker/terrain-stream.ts`). They read
  through a read-only sim accessor (`sim.terrainView()`) and never write to the sim. Skipping a
  send never changes sim state (ADR-004 §1).
- **Consequence of the protocol bump.** FLG1 and save headers carry the protocol version, and
  the reader requires equality (ADR-004 addendum §8 item 3; ADR-007 §6). So P3 rewrites the
  golden log and the golden save as format-only changes, **with their hashes unchanged**. Saves
  from protocol 5 builds are refused as `version`, as for every earlier bump.
- Protocol changes after P3 go through the architect, as an addendum here and in ADR-004.

---

## 6. Gates before the build

### 6.1 Spike R3D-S (go or no-go for three.js)

A throwaway dev-only page, `packages/app/view3d-spike.html`, which the production build excludes
(`bundle.test.ts` asserts it). It runs against stub terrain and the stub backend's ants. **Go**
when all of these hold:

1. The production preview with the real `_headers` CSP shows no CSP violation and no `eval` or
   `new Function` in Chromium and WebKit here, and in Firefox on CI.
2. The gzip size of the lazy 3D chunk (three, tree-shaken, plus the spike code) is at most
   250 KB, and the main entry does not grow by more than 5 KB.
3. 20,000 instanced ants, a 600 cm terrain at medium LOD and one overlay texture render in
   Chromium and WebKit on this host's software GL. Render CPU ms per frame is reported, with the
   load average (CLAUDE.md).
4. Context loss and restore (via `WEBGL_lose_context`) recover, or fall back without a page
   error.

**No-go** on 1 or 2: fall back to raw WebGL2 in `render3d` with the same interface, and the
architect writes an addendum.

### 6.2 Legacy hash invariance

The first sim lane (S-TER) must show, before any other work, that the trail-toy and war-duel
goldens (hashes from their sidecars), m1-colony seed 3 at 3,000 ticks and the m2-nest golden save
are unchanged on its branch. These four hashes stay pinned through
the whole milestone.

---

## 7. Performance budgets

**Sim** (Node, idle machine, load average quoted; X1 is still about 10.9 ms, so ENV gates on a
**paired delta**, ABBA as in `docs/design/spike-two-nest.md` §1, and reports the absolute value):

| Work | Target over `bench-20k-living` |
| --- | --- |
| speed factors (feature and slope) for about 10,000 surface movers | +0.15 ms |
| surface sweep on boundary crossings (blocking biomes) | +0.15 ms |
| water reads while wet; deposit water check | +0.1 ms (0 when dry) |
| runoff pass (once per 50 ticks), amortised | +0.02 ms |
| TERRAIN hash section every 100 ticks, amortised | +0.01 ms |
| **Total, `bench-20k-terrain`** | **≤ +0.5 ms mean**; worst tick during rain ≤ +1.0 ms |

- Generation: ≤ 50 ms at 600 cm and ≤ 300 ms at 3,000 cm (unit bench).
- Zero allocation: the allocation probe runs `env-garden` with a rain event and `bench-20k-terrain`
  (the probe of the ADR-008 addendum 2026-12-02 "pre-deploy fixes", §3).
- Memory: sim terrain ≤ 12 MB at 30 m.

**Render** (render CPU ms per frame; fps is meaningless on this host's software GL):

| Measure | Target |
| --- | --- |
| 3D, 20,000 ants, medium preset, reference laptop (integrated GPU) | ≤ 8 ms CPU per frame (snapshot read, interpolation and instance packing ≤ 3 ms; scene submission ≤ 3 ms; UI ≤ 2 ms) and 60 fps |
| draw calls; triangles (medium) | ≤ 150; ≤ 1.5 M |
| 3D on CI and this host (software GL) | reported for 2 weeks, then gated at p50 ≤ 2.5 × the 2D value on the same runner (relative, because software GL varies) |
| 2D with the terrain base layer | the existing perf e2e budget, unchanged |
| GPU memory (medium, 30 m world) | ≤ 150 MB |
| bundle | 3D chunk ≤ 250 KB gzip, lazy; main entry +≤ 5 KB; first load ≤ 15 MB (spec §13) unchanged |

---

## 8. Tests

| Test | Where | What |
| --- | --- | --- |
| Generator determinism | sim unit | same seed and biome give the same digest twice; another seed gives a different digest; the digest of each `env-*` biome is pinned in a sidecar |
| Generator bounds | sim unit | heights in range; objects ≤ cap; no nest site on a blocking or non-site kind; piles not on water |
| Speed rules | sim unit | flat BARE gives the unchanged speed; uphill is slower and downhill per the table; feature factors; wading |
| Sweep | sim unit | an ant never enters a WALL or WATER cell, including dt = 5 far steps; reflection on the blocked axis; corner case |
| Water conservation | sim unit | `Σ water + out = in` exactly over a rain event on every biome; no negative depth; puddles form in basins; paving drains to its edges |
| Drowning and puddled entrance | sim unit | an ant in deep water dies with DROWNING at the hazard; a puddle over an entrance wets the nest's clay room as rain does |
| Stone cap | sim unit | a section under PAVING has STONE in its top `capDepthCm` rows; its chamber does not collapse at the moist span |
| Legacy invariance | sim and tools | the four pinned hashes (§6.2); `hashedDataFor` of every legacy scenario byte-identical |
| Save | sim unit and tools | TERRAIN round trip; save-continue (ADR-007 §7) adds `env-garden` with saves during rain; digest mismatch refused as `corrupt` |
| Golden | Node and three browsers | new `packages/tools/fixtures/golden/env-garden.flg` and sidecar (`env-golden`, with a rain event and brush strokes over water and paving); the browser e2e reads the hash from the sidecar |
| Zero allocation | sim | §7 |
| Emergence (report only) | tools | `pnpm test:emergence` variant on `garden` terrain: shortest-path traffic share with obstacles is reported, not gated |
| Protocol | protocol unit | `terrain` and `water` codecs round trip; malformed and oversized parts refused; `BIOME_IDS` drift test |
| Camera, footprint, picking, LOD, packing | render3d unit | pure maths: orbit limits, 2D↔3D camera mapping, footprint → focus rectangle clipped to 12 chunks, ray-height-field and ray-slice hits, LOD band choice, packing writes nothing outside the buffer and allocates nothing (allocation counter in the test) |
| 3D e2e | Playwright, Chromium and WebKit here, all three on CI | toggle 2D↔3D keeps the camera centre; the canvas fills the viewport at every breakpoint band (graphic-enhance rule) and on the phone and tablet device emulations; touch pinch, twist and tilt; clicking an ant opens inspect; a brush stroke in 3D logs the same records as the same world stroke in 2D; nest slice blueprint logs `blueprint`; no CSP violation or console error; `?webgl=0` forces the 2D fallback with the toast |
| Visual | Playwright screenshots | each biome at a fixed seed, tick (paused, from a save) and camera, in both themes, in 2D and 3D; Chromium is gated, WebKit is reported (software GL) |
| i18n | ui unit | all new keys in `en.ts` and `sk.ts` (the existing key-set test) |

---

## 9. Lane split

Ownership follows CLAUDE.md:

- sim lanes: `sim`, `tools`, `data`, `eslint.config.js`, `config`;
- client lanes: `app`, `render`, `ui`, `protocol`, `e2e`, and from now on `render3d`;
- architecture: `docs/adr`;
- content: `docs/design` and data content.

Each lane is a worktree on `lane/<name>`, is written test first, and ends with rebase, `pnpm
check` (and e2e when client code or a golden changed), ff-merge, push, worktree removal and
`branch -d`.

| Lane | Owner | Scope | Files owned (exclusive while open) | Needs | Done when |
| --- | --- | --- | --- | --- | --- |
| **ENV-C** Environment numbers | game-designer | `docs/design/environments.md`: per biome the relief, rules, soil profile, climate, rain, light, piles and later predators; per feature kind the walk factor (sourced where ants' speed on substrates is published), slope speed curve, infiltration and run-off, cover and heat, cap depth; wade and block depths, drown hazard. Bibliography rows with `pnpm gen:data` in the same commit. After D-ENV: the values in the data files | `docs/design/environments.md`, `docs/design/bibliography.md`, `packages/data/src/bibliography.json`; after D-ENV: values in `biomes/*.json`, `surfaces.json` | this ADR | numbers with sources or *des*; data gates green |
| **R3D-S** 3D spike | frontend-dev | §6.1 | `packages/render3d/**` (new), `packages/app/view3d-spike.html`, `e2e/view3d-spike.spec.ts` | this ADR | go or no-go reported with numbers; on go the package stays as the R3D base |
| **P3** Protocol contract | frontend-dev | §5: versions, `terrain` and `water` codecs and readers, `BIOME_IDS`, `ready.terrain`, fixtures; golden log and save rewritten format-only (hashes unchanged) | `packages/protocol/**`; `packages/tools/fixtures/golden/*` (rewrite only) | M2 exit gate merged | protocol tests green; goldens replay with unchanged hashes in Node and three browsers |
| **D-ENV** Data schemas | developer | §3: `biome.schema.json`, `biomes/{garden,forest_floor,steppe,urban}.json` (structure, *des* values), `surfaces.schema.json` and `surfaces.json`, scenario `biome` field and rules, `scenarios-env.json`, `hashedDataFor` rule, generated types, `runtime/` conversion (`TerrainRuntime`, slope and walk tables), `tuning.terrain` keys | `packages/data/**`, `packages/sim/src/runtime/**`, `packages/tools/src/{gen-data-types,data-report}.ts` | M2 exit gate merged | data gates green; every legacy canonical JSON byte-identical (test) |
| **S-TER** Sim terrain | developer | §2: `terrain/{planes,generate,runoff,section,sweep}.ts`; the surface move branch and deposit call site in `ants.ts`; the physiology drown hook; the `nestSite` and founding site check; the stone-cap hook in section fill; the puddled-entrance hook in `water.ts`; TERRAIN section registration and installer call; `fm terrain <scenario> [--pgm out]` (digest, stats, height and feature dumps for review); `bench-20k-terrain` in the bench gate as a paired delta | `packages/sim/src/terrain/**`; branches only in `ants.ts` (surface move, deposit site), `physiology.ts` (hook), `validate-intent.ts` (`nestSite`), `founding.ts` (site), `soil.ts` (cap hook), `water.ts` (puddle hook), `scenario.ts` (installer call), `sim.ts` (registration); `packages/tools/src/terrain*.ts`, `bench.ts` scenario row | D-ENV, P3 | §6.2 first; §8 sim tests; §7 sim budget |
| **W-TER** Worker streaming | frontend-dev | `terrain-stream.ts` (parts, objects, water at most 2 Hz with the change counter), resend after `loaded`; stub backend terrain (synthetic hills) for client lanes | `packages/app/src/worker/{terrain-stream,stub-terrain}.ts`, the `real-backend.ts` and `stub-backend.ts` wiring lines | P3 (stub); S-TER (real) | stream unit tests; message sizes as §5 |
| **R2D-TER** 2D terrain layer | frontend-dev | `TerrainStore`, hillshade and feature-colour chunk textures under the overlay, water tint; `ViewRenderer` interface extracted and implemented by `Renderer` | `packages/render/src/{terrain-store,terrain-view,terrain-colors,view-renderer}.ts`, the terrain lines in `renderer.ts` | P3, W-TER stub | render unit tests; screenshots of the four biomes in 2D, both themes |
| **R3D** 3D renderer | frontend-dev (+ mobile-developer for touch) | §4: `Renderer3D` implementing `ViewRenderer`; terrain tiles, props, ants, slice, camera, controls, picking, LOD, presets, context loss | `packages/render3d/**`; the `rotate` and `tilt` actions in `packages/render/src/gestures.ts` | R3D-S go, P3, R2D-TER (interface) | render3d unit tests; spike numbers repeated on the real renderer |
| **UI-3D** Toggle, settings, i18n | frontend-dev + mobile-developer | 2D/3D toggle in the view controls, quality preset, the fallback toasts, rotate and tilt buttons, `env-*` worlds and biome names in the World dialog, en and sk keys (`view3d.*`, `biome.<id>.name`, `surface.<kind>` for inspect); `main.ts` drives `ViewRenderer` | `packages/ui/**` (the toggle, settings and World-dialog files, `i18n/**`), `packages/app/src/main.ts`, `packages/app/src/client/{scenario-table,biome-table}.ts` | R3D, R2D-TER | e2e of §8; tester-ui pass |
| **ART** Look of the environments | illustrator + ui-designer | biome palettes per theme for 2D and 3D, prop geometry style, ant mesh, lighting presets, water look; the style guide entry in `docs/design/` | `packages/render3d/src/art/**`, `packages/render/src/terrain-colors.ts` (after R2D-TER merges), `docs/design/environments-art.md` | R2D-TER, R3D | screenshots signed off by the owner |
| **E-ENV** Exit | developer + tester-ui | `env-garden` golden log and sidecar (one `pnpm golden:update` that adds it; legacy goldens unchanged), the 3D e2e suite and screenshots in CI, the bench gate, the zero-allocation probe rows | `packages/tools/fixtures/golden/env-garden.*`, `e2e/view3d*.spec.ts`, `e2e/env*.spec.ts` | all ENV lanes | §10 exit gate green |

**Order:**

1. **Now**, in parallel with M2-E (no file overlap): **ENV-C** and **R3D-S**. Status 2026-12-10:
   R3D-S is done with a **go** (addendum "spike R3D-S result"); ENV-C's first pass is merged
   (`docs/design/environments.md`, `5fa9c08`) and its data pass waits for D-ENV.
2. **Wave 1, after the M2 exit gate merges:** **P3** and **D-ENV** in parallel.
3. **Wave 2:** **S-TER** (after D-ENV and P3); **W-TER** with the stub, then real; **R2D-TER**;
   **R3D** after the spike's go.
4. **Wave 3:** **UI-3D** after R3D and R2D-TER; **ART** after both renderers merge.
5. **Wave 4:** **E-ENV**, then an owner review of the four environments in both views.

**Conflict notes:**

1. `ants.ts`: S-TER touches only the surface move branch and the deposit call site, and starts
   after M2-E has merged. M3 lanes rebase on S-TER.
2. `packages/render/src/renderer.ts` and `gestures.ts`: R2D-TER first (terrain lines and
   interface), then R3D (gesture actions only). ART does not touch `renderer.ts`.
3. `packages/app/src/main.ts`: UI-3D only, and last among the client lanes.
4. `packages/ui/src/i18n/**`: UI-3D owns it in ENV; ART sends key requests.
5. `packages/data/src/scenarios-*.json`: D-ENV creates `scenarios-env.json`; E-ENV adds only
   `env-golden` rows there, if D-ENV has not.
6. `water.ts` and `soil.ts` (ADR-006 owners are done): S-TER adds the puddle hook and the cap hook, with tests.
7. Protocol changes after P3 go through the architect.

---

## 10. Exit gate (ENV)

- The four environments run in the browser in 2D and 3D. Each has visibly distinct terrain, and
  rain makes puddles that ants avoid or wade.
- `bench-20k-terrain` is at most +0.5 ms mean over `bench-20k-living` (paired, idle machine).
- The `env-garden` golden replays identically in Node and three browsers. The four legacy hashes
  are unchanged.
- Save, load and continue gives the same hash on `env-garden` during rain (ADR-007 §7).
- 3D e2e and visual suites are green in Chromium and WebKit here, and in all three browsers on
  CI. The 3D chunk is at most 250 KB gzip and lazy.
- tester-ui pass on desktop, tablet and phone emulation, with both themes in each.

---

## 11. Place in the milestone plan

- **ENV comes after the M2 exit gate and before M3's sim lanes.** M3 builds directly on it:
  - **M3.1** (clock and environment): the environment grid, `coverQ8`, `heatQ8` and the biome
    `climate` block are its inputs;
  - **M3.2** (weather): rain feeds the runoff, adds rain washing of trails, and replaces the
    biome `defaultEvents`;
  - **M3.3** (garden map): becomes "grow `garden` to 30 × 30 m with lawn, beds, paving, compost,
    tree and pond as ADR-012 rules". No second generator;
  - **M3.10** (overlays and art): temperature and moisture overlays draw on the same world
    textures in both views.
- **The client 3D lanes** (R3D, UI-3D, ART) run in parallel with M3 sim lanes, because they own
  only client packages.
- **M4.** Five colonies at 20,000 ants (the M4 gate of ≤ 25 ms) include terrain. Fog of war
  (M4.7) masks the terrain and overlay textures in both views.
- **M5.** The real indoor layer (M5.1) and human edits of terrain (M5.2–5.3: paving, sealing
  cracks, the mower on tall grass) add the sparse terrain delta section. The art pass (M5.10)
  may replace the procedural props.
- **MS (after M5).** *Messor* gets `steppe` and *Linepithema* gets `urban` as their first biomes.
  The composer and New Game screen (ADR-009 §5.3, §6) read the ENV biome files. A *Formica*
  species is a new roster entry (§13 E3); it is not in ADR-009's roster.
- **Effort:** about 4–6 weeks. The sim part (P3, D-ENV, S-TER, about 2 weeks) is on the M3
  critical path; the client part runs alongside.

---

## 12. Risks

| # | Risk | Check first | Response |
| --- | --- | --- | --- |
| 1 | three.js fails the CSP or bundle gate | R3D-S | raw WebGL2 in `render3d` behind the same interface (§6.1) |
| 2 | Terrain moves a legacy hash | §6.2, first thing in S-TER | find the unguarded branch; never re-pin a legacy golden for ENV |
| 3 | Slope and sweep cost more than §7 at 20,000 | S-TER bench before the runoff work | precompute a per-cell combined speed byte (`walk × slope` for 8 heading octants, a static plane of 8 bytes per cell) |
| 4 | Obstacles break trail emergence (ants stuck behind walls) | emergence variant report | data: fewer blocking kinds, gaps in walls; the sweep reflects instead of stopping |
| 5 | Software GL on CI makes 3D e2e slow or flaky | R3D-S timing in CI | low preset and fixed small viewport in e2e; screenshots gated on Chromium only |
| 6 | Generator output differs between engines | the golden digest in three browsers | integer-only generator (§2.6); bisect by stage digests in debug |
| 7 | Phones overheat or drain in 3D | UI-3D on device emulation, owner trial | low preset on coarse pointers; 3D stays opt-in (§13 E2) |
| 8 | Two GL contexts exhaust GPU memory on weak devices | context-loss test | free the 3D context 60 s after switching back; never both active |

---

## 13. Open questions for the owner

| # | Question | Architect's recommendation |
| --- | --- | --- |
| E1 | Default view: 2D everywhere with 3D opt-in, or 3D by default on desktop? | 2D default everywhere for ENV; revisit after the art pass with real-GPU numbers |
| E2 | 3D on phones: opt-in at the low preset, or desktop and tablet only? | Opt-in on phones at the low preset |
| E3 | *Formica* for the forest floor: which species and when? A *F. rufa*-group mound builder (iconic needle-thatch mounds, but polygynous colonies large enough to need ADR-010), or *F. fusca* (small colonies, fits today's engine)? It is not in ADR-009's roster | *F. fusca* first, researched by game-designer after MS; the *rufa* group with ADR-010 |
| E4 | Until the paired species exist, the four environments are playable with *L. niger* (sandbox-style `env-*` worlds). Accept, or pull species forward? | Accept; species pairing stays with MS (owner decision O1 of 2026-11-29) |
| E5 | `urban` replaces ADR-009's `garden_warm`, and `steppe` becomes *Messor*'s first biome (amends O3) | Accept |
| E6 | Urban "indoor" as a kitchen region on the surface layer now; the real indoor layer with M5.1 | Accept |
| E7 | Update the spec doc (the source of truth): §1 drops "3D rendering" from the v1 non-goals (view only), and §3 lists the four environments. Agents cannot edit the Claude doc | Owner edits; then re-export `docs/spec.md` |
| E8 | ENV world size at most 12 × 12 m; the 30 m garden comes with M3.3 | Accept |
| E9 | Climbing plants (ants on stems, aphid hosts) wait for M3.4 and M3.6, which need a vertical plant layer; in ENV plants are slow ground cover | Accept |
| E10 | Props are procedural low-poly geometry and generated textures (no glTF or asset pipeline) until the M5.10 art pass | Accept |

---

## Addendum 2026-12-10: spike R3D-S result (frontend-dev, lane `r3d-s`)

**Verdict: GO for three.js 0.187.0.** Gate items 1, 2 and 4 pass with margin. Item 3 renders in
Chromium and WebKit, but the per-frame CPU figure is only meaningful in Chromium; the real-device
check belongs to R3D (see "Caveats").

What was built (kept, behind the e2e/dev flag):

- `packages/render3d` (`three` and `@types/three` pinned to 0.187.0, the newest on the registry on
  2026-12-10). It holds pure, unit-tested code (`camera3d.ts` orbit maths, `ant-pack.ts`,
  `heightmap.ts`) and `spike.ts` (the scene).
- `packages/app/view3d-spike.html` plus `src/view3d-spike.ts`. They are emitted **only** when
  `VITE_FM_E2E_STUB` is set (the e2e build). `bundle.test.ts` asserts that the production build has
  neither the page nor three. Parameters: `?ants=N`, `?shape=mesh` (near-LOD cone instead of the
  2-triangle billboard), `?webgl=off` (forces the fallback).
- `@formicarium/render` gained one subpath export, `./interpolate`, so the 3D chunk does not pull
  PixiJS in through the package root. `eslint.config.js` and `vitest.config.ts` list `render3d` in
  the main-thread boundary rule, so it cannot import `sim` or `data`.
- Scene: a 600 cm world, one 128 × 128 segment grid (about 33k triangles, medium-LOD scale)
  displaced in the vertex shader from a half-float height texture (300 × 300, the 2 cm grid), a
  pheromone-style R8 overlay texture, and 20,000 ants in one instanced draw (interleaved
  16-byte-per-ant buffer, z from the height texture) driven by `interpolateAnts` over two
  real-layout snapshot slots (`createSlotViews`, layout 5) that a synthetic walk advances every
  100 ms. Orbit camera: left drag pans, shift or right drag orbits, wheel zooms; touch is one
  finger pan, two-finger pinch and twist.

Measured (host: software GL, Linux, 2026-12-10; load average 6 to 9 from other lanes' browsers;
1280 × 720, pixel ratio 1):

| Gate | Result |
| --- | --- |
| 1. CSP | The preview server sends the production `_headers`. Chromium and WebKit: no `securitypolicyviolation`, no console error, no page error, no `eval` or `new Function` in the chunk (`grep` finds none). three's shaders are compiled by the driver, not by script, so `script-src 'self'` is enough; no `unsafe-eval`, no blob worker and no CSP change was needed. WebKit's `page.screenshot` injects an inline stylesheet that the CSP refuses (`style-src-elem inline`, known, `helpers.watchErrors` already exempts it); the test exempts exactly that one. Firefox on CI: the same spec runs there (not measurable here). |
| 2. Size | Lazy 3D chunk (three, tree-shaken by Rolldown, plus spike code): 543,007 B raw, **133,569 B gzip -9 (130 KiB; Vite reports 135.5 kB)** against the 250 KB limit. Main entry (`index-*.js`) of the production build is **byte-identical** to main's (same content hash, 712,906 B raw, 220,358 B gzip): growth 0 B against the 5 KB limit. `bundle.test.ts` keeps three out of the production build. |
| 3. Render | 20,000 ants, 600 cm terrain, one overlay: renders in Chromium and WebKit. Main-thread CPU per frame (interpolate + pack + `renderer.render`), medians, quad ants: **Chromium 1.5 to 2.7 ms across runs** (p95 2.6 to 3.3; of it 1.2 ms is interpolate and pack of 20,000 ants, 0.2 ms terrain alone with no ants); **WebKit 21 to 41 ms** (7.7 ms with no ants). With `?shape=mesh` (about 270k triangles): Chromium 1.5 ms, WebKit 49 ms. Frame interval is dominated by software rasterisation and says nothing about a GPU: Chromium 430 to 470 ms with 20,000 ants versus 67 ms with none, WebKit 34 to 68 ms. Triangles per frame 72,768 (quad ants) or 272,768 (mesh ants), 2 draw calls. |
| 4. Context loss | `WEBGL_lose_context` `loseContext()` then `restoreContext()`: three's own handlers plus ours resume rendering in Chromium and WebKit (`restores` = 1, frames advance, canvas non-empty, no page error). The loop skips rendering while the context is lost. The extension object must be fetched once at start, because a lost context answers `null` to `getExtension`. |
| Firefox here | No WebGL2: `hasWebGL2()` is false, the entry sets `data-r3d=fallback` and navigates to the 2D app, with no console or page error. The same path is used for any thrown error and for `?webgl=off` (tested in all three browsers). |

Caveats and consequences for R3D:

- The 8 ms CPU budget (§9) is met by a wide margin in Chromium, where GL work runs in the GPU
  process. WebKit's software GL runs the rasteriser in the render call, so its figure (21 to 41 ms, 49 ms
  with mesh ants) is a software-GL artefact, not a measurement of the budget. The budget must be
  re-measured on a real GPU (reference laptop) by R3D, as §10 already says. Do not read the
  Chromium frame interval as fps.
- The instanced buffer must be an `InstancedInterleavedBuffer` (an `InterleavedBuffer` is read per
  vertex: the first spike build drew a handful of garbage shapes).
- The ant positions came from a synthetic snapshot in the real slot layout, not from the sim (the
  main thread may not import it). R3D reads the live `SnapshotView` instead.
- Screenshots: `/home/claude/share/formicarium-m0/r3d-spike/{chromium,webkit}.png`.
- Risk 5 (§12) is borne out: software-GL 3D e2e is slow (about 1 to 3 minutes per browser for the
  spike). R3D e2e should use the low preset and a small fixed viewport.

---

## Addendum 2026-12-10: owner answers to §13, gap decisions, accepted (architect, lane `arch-env2`)

The owner answered §13 on 2026-12-10. This addendum records the answers, sets working defaults
for the points the owner left to the architect, and closes the gaps that ENV-C found while filling
this ADR (`docs/design/environments.md` §10.1, cited as EN§x). Where it and the body differ, this
addendum wins. The status is now **Accepted**.

### 1. Owner decisions (binding)

| # | Decision | Effect on the body |
| --- | --- | --- |
| E1 | **2D is the default view on every device.** 3D is opt-in. | §4.1 "Default and fallback" stands. The opt-in is an entry in **Settings** (UI-3D). UI-3D adds no 2D/3D button to the view controls unless the owner asks for one; the rotate and tilt buttons of §4.7 show only while 3D is active. The choice is remembered in local settings. |
| E2 | **Phones may opt in to 3D, at the low preset.** | On a phone (the phone layout of `docs/design/ux-mobile.md`, coarse pointer) enabling 3D starts at `low` (§4.9). Default, owner may revise: the preset selector stays available, so a phone user can raise it. Tablets keep the §4.9 rule (`low` on a coarse pointer, selectable). |
| E4 | **All four environments are playable with *L. niger*** until the paired species exist. | §3.2 status column and §3.3 `env-*` scenarios stand. Species pairing stays with MS after M5 (ADR-009 owner decision O1). |
| E5 | **`urban` replaces `garden_warm`, and `steppe` is *Messor*'s first biome.** | §3.2 reconciliation is now binding. ADR-009 decision O3 is amended by the ADR-009 addendum of 2026-12-10 "O3 amended by ADR-012 E5". |
| E7 | **The spec is revised for the 3D view and the four environments.** | The exact replacement text for spec §1 and §3 is in `docs/spec-revision-2026-12-10.md`, for the owner to apply to the source doc and then re-export `docs/spec.md`. `docs/spec.md` is not edited by agents. |

### 2. Working decisions (default, owner may revise)

| # | Decision | Notes |
| --- | --- | --- |
| E6 | The urban "indoor" part is a kitchen **region on surface layer 0** (FLOOR bounded by WALL with a door gap). The real indoor layer (ADR-003 column 7, spec §3) comes with M5.1. | As §3.2. |
| E8 | ENV worlds are **at most 1,200 × 1,200 cm**. The 30 m garden comes with M3.3 and the same generator. | ENV-C uses 600 × 600 (garden, urban) and 1,000 × 1,000 (forest floor, steppe), inside the bound (EN§0.2). If `bench-20k-terrain` or generation misses §7, those two drop to 600 × 600 (EN§10.1 Q2). |
| E9 | **Climbing waits** for M3.4 and M3.6 (a vertical plant layer). In ENV, PLANT and TALL_GRASS are slow ground cover and TRUNK blocks. | |
| E10 | **Props are procedural** low-poly geometry and generated textures until the M5.10 art pass. No glTF loader, no asset pipeline. | |

### 3. E3 *Formica* for the forest floor (answered: *F. polyctena*, see §7)

The body (§13 E3) recommended *F. fusca*; ENV-C recommends a scaled-down *F. polyctena*
(EN§0.3 E2, EN§10.1 Q6). Both fit after MS (O1); neither is in ADR-009's roster yet.

| | *F. fusca* | *F. polyctena*, scaled down |
| --- | --- | --- |
| Forest identity | No mound: it nests in soil and stumps (R§2.1). The forest floor's signature, the needle-thatch mound, is missing for the player. | The thatch mound is the hero object (EN§3.6–3.8). |
| Engine fit | Fits today's engine: one queen, soil nest, a species numbers file and nothing else. | Needs mechanics that do not exist: THATCH mound building by carrying needles (EN§10.1 Q8, a carried type and a BUILD variant of DIG), the mound heat core (EN§3.6, mechanic 16), probably more headroom (§4 below), and polydomy (ADR-009 §3, built in MS). |
| Colony size | Small colonies; no ADR-010 needed. | About 900 game workers on the forest's food without ADR-010 (EN§3.4); only the spec's boss colony of 100,000+ needs ADR-010. |
| Later content | It is the host and victim for *F. sanguinea* raids and *F. rufa* founding (EN§3.5), so it is needed on the map anyway. | It is the iconic wood ant; *F. rufa* can be the AI boss. |
| Cost and risk | Low: content only. | High: two to three new sim mechanics, a balance pass, and a dependency on MS polydomy. |

Either choice leaves ENV unchanged: the forest floor ships with *L. niger* (E4). The choice decides
which numbers file the game-designer writes after MS, and whether a mound mechanic lane is
planned. **Owner question:** *F. fusca* first (cheap, but no mound), or *F. polyctena* (the mound,
but after the MS mechanics and a mound lane)?

### 4. Gaps in this ADR found by ENV-C (EN§10.1 Q5, Q3, Q4), decided

**G1. TRUNK, feature kind 18** (Q5a). Accepted; id 18 is fixed forever (§2.3 row added).

- `blocksFlag` yes, `nestSiteFlag` no, `coverFraction` 1.0, `infiltrationMmPerGameHour` 0,
  `heightProfile` **`none` in the sim plane**. A blocking kind is never walked on, and raising the
  height plane by metres would give the neighbouring cells grades that mean nothing. The visual
  height is the object list's `heightHq` (§2.6 stage 3: a `scatter` disc with `radiusPu` and a
  height range from the placement rule). R3D draws it as an instanced tapered cylinder (§4.4); R2D
  draws a disc in the ART colour.
- **Piles at trunks** (EN§3.4 honeydew, EN§5.4). `pileRules` entries (ADR-009 §5.1) gain an
  optional `nearKind` (a `surfaces.json` id) and `perObjectCount`. For each object of that kind,
  in object-list order, the installer places the pile on the first free cell (not blocking, not
  WATER, no water at tick 0) found by scanning rings of growing radius around the object's
  disc, in a fixed order (east first, counter-clockwise). No extra draws.
- Climbing a trunk waits for arboreal movement (E9).

**G2. Canopy per region** (Q5b). `regions[]` entries (ADR-009 §5.1) gain an optional `shape`
(`rect`, the default, or `ellipse`, inscribed in the rectangle) and an optional
`canopyShadeFraction`, which overrides `light.canopyShadeFraction` inside the region (later
regions win). S-TER derives a plane `canopyQ8` (Uint8, environment grid, derived, not hashed, not
saved, at most 64 KB) with the other derived planes of §2.6 stage 5. It has **no sim effect before
M3.1**. M3.1's surface temperature becomes `Tair + heatOffset(heatQ8) − shade(coverQ8, canopyQ8)`;
M3.1 fixes how the two combine. The views read the biome id only, as before; a dappled-light look
that needs `canopyQ8` on the main thread goes through the architect (a `terrain` format change).

**G3. Step relief** (Q5c). `terrain.relief` gains `steps[]` (at most 2):
`{ axis: "x" | "y", atFraction, heightMm, widthCm, lowSide: "before" | "after",
wobbleAmplitudeCm, wobbleWavelengthCm }`.

- Generation runs right after the octaves of stage 1, with draw stage id **6** in the key formula
  of §2.6 (`TERRAIN_KEY + 6 × 2^24 + index`), so the ids of stages 1–5 do not move.
- The step line lies across `axis` at `atFraction` of the world length, moved by a 1D lattice
  value noise of `wobbleAmplitudeCm` and `wobbleWavelengthCm` (draws as stage 1, the integer
  smoothstep of stage 1).
- For each cell, `d` is its signed distance in cells from the line (positive on the high side) and
  `w = max(1, widthCm / 2)` cells. With `t = clamp(floor((d × 256 + w × 128) / w), 0, 256)`, the cell
  gains `(heightHq × s(t)) >> 8`, where `s` is the stage-1 smoothstep. Integer only.
- Every cell on the high side beyond the ramp gets the full height. The grade clamp (±127, about
  63°) makes a narrow step a steep slope in the sim: slow per `slopeSpeedQ8`, never blocking. The
  3D view draws the face from the same height texture (the near LOD has 2 cm vertex spacing, §4.3).
- `widthCm` is at least 2 (one cell). ENV-C sets the loess bank (EN§4.1, 30 cm, *des*).

**G4. The kerb is a step, not a wall** (Q5d). The urban kerb (EN§5.1 rule 7) becomes a G3 step
term (12 cm, `widthCm` 2, no wobble, the street on the low side). It is not a WALL `line` rule, so
it needs no gaps. Ants climb it at the steep-slope speed for one or two cells (`gradQ6` clamps at
127 for a 12 cm rise over one cell). Run-off flows over it to the street side by the runoff rule.
WALL stays for house walls, counters, bins and benches.

**G5. Walk factor above 1** (Q5e). `walkSpeedFraction` may go up to **1.25** (schema maximum;
Q8 up to 320). BARE stays exactly 1.0, the reference of the "flat BARE gives the unchanged speed"
test (§8). The speed rule of §2.4 item 1 is unchanged: `s × 320 >> 8` cannot overflow, and the
sweep (item 2) sizes its DDA from the actual step length, so a faster step only crosses more
cells. ENV-C sets PAVING and FLOOR above 1 only with a source or a *des* row with `verify: yes`
(EN§1.5 found no published value). The emergence report (§8) shows whether faster paving moves
trail choice.

**G6. Per-biome tuning overrides** (Q3). The biome file gains a `tuningOverrides` block with a
**closed allow-list** of tuning keys. The initial list: `water.rainGroundwaterRiseCm`,
`collapse.rainWetDepthCm`, `climate.moundBonusC`.

- Validation: each key exists in the tuning schema, keeps its unit suffix, and its value lies
  inside that key's schema range.
- Load: the loader applies the overrides to a copy of the tuning object **before** the runtime
  conversion (`packages/sim/src/runtime/`), for biome scenarios only. Code reads tuning as today;
  no call site knows about biomes.
- Hash: the overrides are part of the biome file, which only biome scenarios hash (§3.3), so no
  legacy or M2 hash moves. The tuning section itself does not change.
- The allow-list grows only by an addendum here. A soil variant (G9) may carry its own
  `tuningOverrides`, which win over the biome's.
- Rejected: moving the keys into the biome for good. Legacy and M2 scenarios have no biome, so the
  keys would need a second home and the M2 data hash would move. `moundBonusC` may later become a
  material property (THATCH); that is decided with the mound mechanic (§3).

**G7. Mound height and headroom** (Q4). The section keeps **32 headroom rows** (ADR-006 §3.3) in
ENV for every biome; the mound stays at most 30 cm in the sim (`moundHeightMaxCm` ≤ 30). The 3D
view draws the mound from the entrance record's `moundCells` (§2.5) with a view-only vertical
scale per biome, an ART token `moundViewScale` in 1–3 (default 1). It changes no sim value and no
hash. Raising the headroom (for example 64 rows for a wood-ant mound) is decided with the
*Formica* mound lane, after E3, against the ADR-006 §13 memory budget.

**G8. New soil materials** (EN§2.3). Material ids **THATCH 9, LOESS 10, GRAVEL 11** are accepted
and fixed forever (ADR-006 §3.1 reserves 9–15). D-ENV puts their rows in a new file
`packages/data/src/materials-env.json` (the `materials.json` schema), **not** in
`materials.json`, because `materials.json` is hashed by the M2 scenarios and the `m2-nest` golden
save stays pinned through ENV (§6.2). `hashedDataFor` adds `materialsEnv` only when
`scenario.biome` is set, and the sim merges both tables at load for biome scenarios. ENV-C's
numbers are *des* until reviewed. THATCH has no use until the mound mechanic exists; the row is
harmless.

**G9. Soil variants** (EN§4.2). `biome.soil` may be either one ADR-006 §3.3 block or
`{ variants: [{ weight, ...block, tuningOverrides? }] }` (at most 4). The installer picks one at
load with the WORLDGEN draw `TERRAIN_KEY + 7 × 2^24`, by cumulative integer weights. The choice is a
pure function of the seed, so it needs no hash word; `fm terrain` prints it.

### 5. Lane plan status (replaces the "Order" status of §9)

| Lane | Status 2026-12-10 | Added scope from this addendum |
| --- | --- | --- |
| ENV-C | first pass merged (`ecea2db`, `5fa9c08`); data pass waits for D-ENV | rework EN§5.1 rule 7 as a step (G4); values for TRUNK, steps, region canopy, `tuningOverrides`, soil variants, `materials-env.json` |
| R3D-S | **done, go** for three.js 0.187.0 (`0ef1dd2`, `71fe065`, `3f823e6`) | — |
| P3 | after the M2 exit gate | none: feature kind 18 and the G3 heights travel in the existing `terrain` format 1 |
| D-ENV | after the M2 exit gate | TRUNK row, `relief.steps`, region `shape` and `canopyShadeFraction`, pile `nearKind`/`perObjectCount`, `tuningOverrides` with the allow-list validator, soil `variants`, `materials-env.json` and its conditional hash, `walkSpeedFraction` ≤ 1.25 |
| S-TER | after D-ENV and P3 | step stage (G3), `canopyQ8` (G2), TRUNK without sim height (G1), piles at trunks (G1), tuning overrides at load (G6), soil variant pick (G9), material merge (G8) |
| W-TER, R2D-TER | wave 2 | TRUNK disc in 2D |
| R3D | wave 2; the spike code in `packages/render3d` is its base | TRUNK prop, kerb and bank from the height texture, `moundViewScale` |
| UI-3D | wave 3 | the opt-in lives in Settings (E1); phone start preset `low` (E2) |
| ART, E-ENV | waves 3 and 4 | `moundViewScale` per biome |

The M2 exit gate is still the start of wave 1. M2-BAL3 (nest size and the queen rule, ADR-006
addendum "M2-BAL3 queen placement") is on the M2 critical path, not ENV's.

### 6. Still open for the owner

Closed by §7 (2026-12-10). The original list:

- **E3** *Formica* species (§3 above).
- From ENV-C, not blocking ENV: EN§10.1 Q8 (how thatch is built: a species mechanic or a general
  mound material with M5's terrain deltas) and Q9 (should a temperate species lose something when
  `urban` gives it no winter).

### 7. Further owner answers (2026-12-10, architect, lane `arch-m2x`)

Later on 2026-12-10 the owner answered the points of §6 and revised E2. Where this section and
§1–§6 differ, this section wins.

| # | Owner decision | Effect |
| --- | --- | --- |
| E3 | **The forest floor's species is a scaled-down *Formica polyctena*** with its needle-thatch mound (ENV-C's recommendation, EN§0.3 E2), not *F. fusca*. | The game-designer writes a *F. polyctena* numbers file after MS (ADR-009 owner decision O1 unchanged). It depends on two pieces of work that do not exist yet: (1) **MS polydomy** (ADR-009 §3, `mechanics.polydomy`, built in MS with *Linepithema*), because *F. polyctena* is polygynous and polydomous (EN§0.3, `seifert2021`); (2) a new **mound-building lane** (working name **MOUND**): THATCH (material 9, G8) built by carrying litter (needles, later resin) to the mound, a BUILD variant of DIG or a DUMP-like task, the carried type it needs, and the mound heat core (EN§3.6). MOUND needs its own architect addendum before it starts (carried type and protocol, hash sections, the THATCH row in `materials-env.json`), and comes after MS polydomy. The forest floor still ships with *L. niger* until then (E4). *F. fusca* stays wanted later as the host of *F. sanguinea* and *F. rufa* (EN§3.5). |
| G7 | **Headroom is decided with the MOUND lane.** | The 32 headroom rows and `moundHeightMaxCm` ≤ 30 of G7 stay for ENV. Whether a wood-ant mound needs more (for example 64 rows) is decided in the MOUND addendum against the ADR-006 §13 memory budget, not before. |
| Q8 | **How thatch is built (EN§10.1 Q8) goes to the MOUND lane** (designer and architect together). | Closed here as a scheduling question; the mechanic itself is that lane's design. |
| Phones | **Phones are a version 1 goal.** | `docs/spec-revision-2026-12-10.md` Change 1 drops "mobile phones" from the v1 non-goals, and its Change 5 target-platform row ("phones supported") is now part of the requested change, not optional. Both are updated in that file. |
| E2 (revised) | **Phone players may raise the 3D preset above `low`.** | 3D on a phone still *starts* at `low` (§4.9, E2), and the preset selector in Settings offers `medium` and `high` on phones too. This was the default in E2; it is now the owner's decision. The automatic downgrade of §4.1 (render CPU p95 over 33 ms for 5 s) still applies. UI-3D must not hide the selector on a coarse pointer. |
| Q9 | **No penalty for *L. niger* without winter in `urban`** (EN§10.1 Q9, designer question closed). | A temperate species in `urban` simply skips hibernation; no fitness cost, no missing brood pause. Nothing to build. If M3.8 (winter) later adds a cost for skipped hibernation, it needs a new owner decision. |

Still open for the owner from this ADR: nothing. Open design work: the MOUND lane (after MS) and
its addendum.

## Addendum 2026-12-11: P3 as built (frontend-dev, lane `p3`)

Checked against main `2fe52b9`. The protocol contract of §5 is in `packages/protocol`. No sim, data,
render, render3d or worker code changed; W-TER (`terrain-stream.ts`, stub backend) and S-TER
(`sim.terrainView()`) build on it.

**Versions.** `PROTOCOL_VERSION` 5 → **6**. `SNAPSHOT_LAYOUT_VERSION` 5, `INPUT_LOG_VERSION` 5,
`ENTITY_LAYOUT_VERSION` 3, `SAVE_FORMAT_VERSION` 1 and `WORLD_OBJECTS_FORMAT` 4 are unchanged.
Feature kind 18 (TRUNK) and the G3 step heights travel in `terrain` format 1, as the 2026-12-10
addendum said: no format change.

**Messages** (`packages/protocol/src/terrain.ts`, exported from the package index).

- `FromWorker` gains `{ type: 'terrain'; buffer }` and `{ type: 'water'; tick; buffer }`;
  `ready` gains the optional `terrain?: boolean` (absent means false).
- `terrain` format 1 is byte for byte the §5 layout: 16-word header, chunks of 12,296 bytes (`cx`,
  `cy`, `Uint16[4096]` height, `Uint8[4096]` feature), then the 8-word objects in the last part.
  Constants: `TERRAIN_CHUNK_BYTES`, `MAX_TERRAIN_CHUNKS_PER_PART` 64, `MAX_TERRAIN_OBJECTS` 4,096.
  API: `encodeTerrain`, `readTerrain` (validating reader, plane views without copies),
  `decodeTerrain`, `splitTerrainChunks`, `terrainChunkGrid`, `terrainMessageBytes`, and
  `createTerrainMirror` / `applyTerrain`, which merge the parts of one send into world-size
  height and feature planes plus the object list (for the stub, the stores and tests).
- `water` format 1: `[1, Ew, Eh, wetCellCount]` then `Uint16[Ew × Eh]`; `encodeWater`,
  `readWater` (= `decodeWater`, the plane is a view), `waterMessageBytes`. The byte length is
  `16 + 2 × Ew × Eh` and can be 2 mod 4 for an odd cell count; the reader does not require
  alignment.
- `BIOME_IDS` (`garden` 0, `forest_floor` 1, `steppe` 2, `urban` 3), `biomeIndexOf`, `FeatureKind`
  (0–18, `FEATURE_KIND_COUNT` 19). The drift test against the data package's biome files cannot
  live in `protocol` (it may not import `data`); it belongs to D-ENV or S-TER, which own both
  sides.
- Fixtures: `fixtures/terrain-v1/` (`terrain-hills-0.bin`, `water-hills.bin`, `manifest.json`),
  built by `terrain-fixture.ts` and kept equal by a test (`UPDATE_FIXTURES=1` regenerates). They
  are synthetic hills with a pond, a stone, a log and two trunks, not the sim generator.

**Decisions where the ADR was silent.**

1. `Tw`, `Th` ≤ 2,048 (the log bound); `Ew = ceil(Tw / 8)`, `Eh = ceil(Th / 8)` are checked in
   both directions, as are `cellPu` 512, `envCells` 8 and the reserved words 14 and 15 (must be 0).
2. Parts: `partIndex` in `0 … partCount − 1`, `partCount` at most `ceil(chunks / 64)` for the world
   size. Every part repeats the header fields. Objects only in the last part (earlier parts must
   have `objectCount` 0); the last part may have no chunks. Part 0 of a send resets a mirror, so a
   resend after `loaded` replaces the previous data; parts out of order throw.
3. Chunks beyond the world edge are padded with 0 (height 0, BARE) and the mirror crops them.
4. Object `kind` is a feature-kind id (0–63 accepted); `heightHq` 0–65,535; `variant` 0–255;
   `radiusPu` ≥ 0. A disc has `x2 = x`, `y2 = y`.
5. `digestA/B` are signed i32 on the wire and opaque to the client.
6. The worker (W-TER) still owns the encoders' call sites and the 2 Hz rule; the protocol package
   only offers the codecs. Nothing in P3 runs per tick.

**Goldens (format only).** `PROTOCOL_VERSION` is a header field of FLG1 logs and saves, so
`trail-toy.flg` and `war-duel.flg` differ from before in header byte 7 only, and `m2-nest.fmsave`
in its header and the embedded, recompressed log. The sidecars did not change: trail-toy
`cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`, m1-colony `f04fd50efbf24d3e`, m2-nest save
`2cfa28083de8ee20` (final `d9b35aa2cda20f32`). Saves written by protocol 5 builds are now refused
as `version`.

**Tests.** `terrain.test.ts` (constants, byte layout, round trips, validation on encode and read,
parts, mirror, water, fixtures) and the version assertions of the `v2`–`v5` contract tests, which
now expect protocol 6 (the save-header test also checks that a protocol 5 save is refused).

---

## Addendum 2026-12-11: D-ENV as built (developer, lane `d-env`)

Lane D-ENV built the data side of this ADR in `packages/data`, plus the schema list and the
`design-env-numbers` pseudo key in `packages/tools/src/gen-data-types.ts`. Nothing in `sim`,
`protocol`, `render` or `ui` changed. The values are those of
`docs/design/environments.md` unless a row below says otherwise.

### 1. What exists

| Item | File | Notes |
| --- | --- | --- |
| Surface kinds | `schema/surfaces.schema.json`, `src/surfaces.json` | 19 kinds as an object keyed by the §2.3 names (`BARE` … `TRUNK`), each with `kindId`. The TRUNK row is kind 18 (G1). `walkSpeedFraction` has a schema maximum of 1.25 (G5); no shipped row is above 1 (PAVING and FLOOR stay 1.0, there is no source). |
| Environment materials | `schema/materials-env.schema.json`, `src/materials-env.json` | THATCH 9, LOESS 10, GRAVEL 11 (G8), the `MaterialDef` row shape of `materials.json`. `materials.json` is untouched. |
| Biomes | `schema/biome.schema.json`, `src/biomes/{garden,forest_floor,steppe,urban}.json` | §3.1 blocks, plus `relief.steps` (G3, G4), region `shape` and `canopyShadeFraction` (G2), pile `nearKind` and `perObjectCount` (G1), `tuningOverrides` (G6) and soil `variants` (G9). There is no `garden_warm` file (E5). |
| Terrain tuning | `schema/tuning.schema.json`, `src/tuning.json` (`terrain` section) | Slope curves, wade and block depths, drown hazard, entrance flood depth, evaporation, `surfacePeakHour`, `annualDampingDepthCm`, `aspectSunGainC`. |
| Scenarios | `src/scenarios-env.json`; scenario field `biome` | `env-garden`, `env-forest`, `env-steppe`, `env-urban`, `bench-20k-terrain`, `env-golden`. Exported as `ENV_SCENARIOS`; `ENV_DATA_FILES` carries them. |
| Hash | `canonical.ts` | See 4. |
| Validators | `env-rules.ts`, `validate.ts` | `validateSurfaces`, `validateMaterialsEnv`, `validateBiome`, `ruleBiomeScenario`, `TUNING_OVERRIDE_ALLOWLIST`, `SURFACE_KIND_NAMES`. |
| Generated types | `src/generated/types.ts` | `pnpm gen:data` (the three new schemas are in `SCHEMA_NAMES`). |

### 2. Key names changed by the unit-suffix rule

ADR-005 §3 requires every numeric key to end with its unit suffix, and `lintSchema` enforces it.
These keys of the ADR text therefore have other names. S-TER reads the new names.

| ADR or ENV-C name | Built name |
| --- | --- |
| `biome.rain.mmPerGameHourAtFull` | `rain.fullIntensityMmPerGameHour` |
| `terrain.basins.count` | `terrain.basins.basinCount` |
| pile rule `count` | `pileCount` |
| soil variant `weight` | `weightCount` (integer 1 to 100, cumulative integer pick) |
| predator `densityPerSquareMetre` | `densityPerSquareMetreCount` |
| ENV-C `indoorTemperatureC` = `max(20, outdoor daily mean + 2)` | `indoorTemperatureC` 20 (the floor) and `indoorOverOutdoorC` 2 |
| ENV-C `slopeSpeed` breakpoints | `terrain.slopeSpeedUphill` and `slopeSpeedDownhill`, arrays of `{ gradeRatio, speedFraction }`; `gradeRatio` is `gradQ6 / 64` (0, 0.578125, 1, 1.984375 for gradQ6 0, 37, 64, 127) |

`UNIT_SUFFIXES` gains `Hour` and `Hours` (clock hours, `docs/design/environments.md` §0).

### 3. Structure decisions where the ADR left room

1. **Region parameters.** Rule modes `rect`, `line` and `joints` take their extent from a named
   region (`region` is required and not `any`); `noise` and `scatter` take `any` or a region.
   A `line` rule is a thin region with `gapCount` and `gapWidthCm`. A `scatter` rule has exactly
   one of `perSquareMetreCount` and `totalCount`, a diameter `sizeMinCm`..`sizeMaxCm`, an optional
   capsule length and an optional height range in mm. The validator rejects parameters that the
   mode does not use. `over` lists kind names, or `ALL`.
2. **Soil.** `biome.soil` is either one block (bands, stones, roots, groundwater, moisture) or
   `variants` only; mixing the two is rejected. Bands may mix `topsoil`, `clay`, `sand`, `loose`
   and the G8 names `thatch`, `loess`, `gravel`. The urban `soil` carries `cavityCount`,
   `cavityWidthCm` and `cavityHeightCm` (read later by MS). Steppe variants are `loess` (weight 3)
   and `sand` (weight 1); ENV-C names loess as the default and gives no weights, so the 3 : 1 is a
   design value.
3. **Overrides.** `tuningOverrides` has the three allow-listed leaves as typed properties, so any
   other key is "unknown" at the schema. `ruleTuningOverrides` also checks, against the tuning
   schema document, that each key exists there, keeps its unit suffix and that its value is inside
   the tuning range. A test pins that the biome schema ranges equal the tuning schema ranges.
   To make the ENV-C values legal the tuning schema ranges were widened (values unchanged, and a
   schema is not hashed): `water.rainGroundwaterRiseCm` minimum 10 to 0 (steppe: no perched water
   table), `climate.moundBonusC` maximum 5 to 10 (forest thatch 6; ENV-C's own range is 3 to 10).
   The forest carries the three overrides at biome level; the steppe carries per-variant
   overrides; the urban carries the three at biome level (`moundBonusC` 0, no mound); the garden
   has none.
4. **Height budget.** The validator checks that the lowest generated height (`baseMm` minus the
   octave amplitudes, the deepest basin and the pond) is not below zero, and that the highest
   (base, octaves, steps and the tallest raising placement) fits the Uint16 plane (16,383 mm).
5. **Rain.** `rain.defaultEvents` uses the scenario `rain` event shape; the validator requires one
   event per `rainDaysPerYearCount`, sorted, non-overlapping and ending inside the 28-day year.
   Event days are design values: ten per year in the garden, forest and steppe (intensities sum to
   1.5, which is mean 0.15 with one heavy event; the forest is × 0.75), four in the urban (sum 1.2,
   the heavy event on game day 16.5). The steppe has no event between game days 9 and 16: ENV-C §1.4
   says "7 game days, game days 9–13", which does not agree with itself, so the wider window is
   kept free.
6. **Entrances and landing.** A biome scenario with a founding nest must land on the biome entrance
   (`ruleBiomeScenario`), and its world size must equal the biome's.

### 4. Hash and legacy bytes

- `hashedDataFor` adds `biome`, `surfaces` and `materialsEnv` only when `scenario.biome` is set. A
  biome scenario also counts as an M2 scenario for hashing (it hashes `materials`, the full
  tuning and the M2 species keys), because its soil comes from the biome.
- The `terrain` tuning section is hashed only by biome scenarios (`ENV_TUNING_SECTIONS`). Every
  other scenario hashes the tuning without it, so adding the section moved no hash.
- `packages/data/src/legacy-canonical.json` holds the SHA-256 of the canonical JSON of all 28
  legacy and M2 scenarios, taken at `2fe52b9` before any D-ENV change. `env-data.test.ts`
  recomputes them. They are equal, which is a stronger statement than the four golden hashes
  (trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`, m1-colony `f04fd50efbf24d3e`,
  m2-nest save `2cfa28083de8ee20`), which stay as they were.
- `SCHEMAS` is unchanged (seven entries); the three new schemas are in `ENV_SCHEMAS`, because the
  sim's loader-coverage test counts `SCHEMAS`.
- The env scenarios are built on the `m2-nest` founding colony (and `bench-20k-nest` for
  `bench-20k-terrain`), not on `m1-colony`. A biome soil needs the M2 section nest; the §3.3 text
  "the m1-colony founders and nest template" cannot be met with the flat M1 chamber. They list no
  piles of their own (the biome `pileRules` supply them, except the bench, which keeps its fixed
  piles) and no events (the biome supplies them), except one rain event in `bench-20k-terrain`
  and `env-golden`.

### 5. Content decisions and approximations

- **TRUNK heights.** ENV-C gives no tree height. The TRUNK rules carry design heights of 2,000 to
  4,000 mm (garden) and 3,000 to 4,000 mm (forest, urban), the schema maximum; R3D may scale the
  view. They are not in the sim plane (G1).
- **Roots near trunks.** `terrain.rules` have no `nearKind` (G1 adds it to piles only), so the
  forest's "1 ridge per m² near trunks" is a plain scatter at 0.3 per m².
- **Seasonal piles.** The pile rule has no season window (that waits for M3.4). Nectar, elaiosome
  seeds, resin and the caterpillar pulse are left out; the seed and prey piles of the steppe and
  the other renewing piles are always on.
- **Steppe sand.** The sand cover is 0.06 for both soil variants; ENV-C's 0.6 for the `sand`
  variant needs a rule that depends on the picked variant (S-TER question).
- **Urban wall foundation.** The impassable column under the house wall has no field; it needs an
  S-TER or MS decision.
- **Kerb.** A step (`axis y`, 12 cm, `widthCm` 2, street on the low side), not a WALL line (G4).
- **Walk factors** for BARE, PAVING and FLOOR are 1.0; blocking kinds are 0.
- **Sources.** Every `x-sourced` value (surfaces, materials-env, biome climate, rain, light and
  soil) has a `sources` entry with a bibliography key, the confidence code and `verify`; the
  pseudo key `design-env-numbers` (reasoning in `docs/design/environments.md`) is generated next
  to `design-m2-numbers` by `gen-data-types.ts`. `docs/design/bibliography.md` is unchanged, so
  `bibliography.json` only gained that pseudo entry.

### 6. Left for later lanes

- `packages/sim/src/runtime/` conversion (`TerrainRuntime`, the 256-entry slope table, walk Q8,
  height `hq`, the `evapMmPerGameHour` accumulator) is S-TER's, because this lane did not touch
  sim.
- `fm data-report` does not list the new files' review rows yet.
- The runoff flow constant `flowQ8` of §2.4 item 5 has no number in this ADR or in ENV-C, so no
  tuning key exists for it. S-TER needs a design value from the game-designer.
- `moundHeightMaxCm`, `moundHeatCoreC` (species mechanics) and the `biome.<id>.blurb` i18n keys
  belong to the *Formica* lane and UI-3D.

---

## Addendum 2026-12-11: S-TER pre-build rulings (architect, lane `ster-rule`)

Rulings on `docs/design/environments.md` §11 (commit `a8d95ff`, cited as EN§11.x), checked
against main `a8d95ff` before S-TER starts. Where this addendum and the body or earlier addenda
differ, this addendum wins. S-TER records what it built in its own "as built" addendum.

### 1. Rain indoors: option (c), a per-kind `roofedFlag`

**Decision.** `surfaces.json` kinds gain a required boolean **`roofedFlag`**: `true` for FLOOR,
`false` for every other kind. §2.4 item 5 "Rain in" now reads: *every environment cell whose
`dominant` kind is not roofed gains this cadence's rain.* Flow, infiltration and evaporation are
unchanged, so water that runs in under the door gap stays indoors until it evaporates (FLOOR
infiltration stays 0).

| Option | Verdict | Why |
| --- | --- | --- |
| (a) skip FLOOR-dominant cells, as EN§11.6 words it | rejected | Same sim behaviour as (c), but a kind id hard-coded in `runoff.ts`. A later indoor or covered kind (M5.1 rooms, a porch, a shed) would need a code change and another ADR edit. |
| (b) FLOOR infiltration 60 | rejected | A data hack: FLOOR becomes a drain, so the water that flows in under the door also vanishes, and the kitchen's "dry floor, wet doorway" reads wrong. It also hides the meaning of the value from the data review. |
| (c) `roofedFlag` per kind | **accepted** | Data names the property; the code reads a per-kind byte table like `walkQ8` and `infilHq`. Same cost as (a). |

**Determinism and hash scope.** The rule is a table lookup `roofed[dominant[e]]` built at init;
no draw, no float, no new state. `surfaces.json` is hashed only when `scenario.biome` is set
(D-ENV addendum §4), so only `env-*` data hashes move. FLOOR exists only in `urban`, so only
`env-urban` behaviour changes. No S-TER code is merged yet and no env golden exists, so no pinned
hash moves; trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`, m1-colony
`f04fd50efbf24d3e` and the m2-nest save `2cfa28083de8ee20` must stay as they are.

**Format impact: none.** No new plane (the flag is per kind, read through the derived `dominant`
plane), no TERRAIN section word (§2.7), no save field, no `water` or `terrain` format change
(P3, both format 1), no `PROTOCOL_VERSION` bump. The views need nothing: the rain overlay may
ignore it in ENV.

**Instructions for S-TER.**

1. `surfaces.schema.json`: add `roofedFlag` (boolean, required, `Flag` suffix per ADR-005 §3)
   and bump `surfaces.json` `schemaVersion` 1 → 2 (a shape change, §3.3 and ADR-005 §9). Run
   `pnpm gen:data`.
2. Runtime: a `roofed` Uint8 table of 64 entries next to `walkQ8` and `infilHq`.
3. Rain in skips roofed cells; the ledger's "rained" counts only what was added, so
   `Σ water + out = in` stays exact.
4. Test: in `env-urban` with the heavy event, every FLOOR-dominant environment cell has
   `waterHq` 0 at the event's end unless a neighbour sent it water; a flat all-FLOOR test world
   stays dry under rain.

### 2. Runoff order and edge drain (EN§11.1): confirmed, with three additions

The six-step order of EN§11.1 (rain in, freeze `F` and `L`, flow, `waterHq = F + out`,
infiltration, evaporation) is consistent with §2.4 item 5, which names the terms but not their
order. It is now the rule. The edge drain (a missing neighbour counts as level `groundHq[c]` with
no water, so `t = min(F[c] >> 2, (F[c] × flowQ8) >> 10)`, booked as drained; without
`edgeDrainFlag` the side is skipped) is the §2.4 "outflow only when `edgeDrainFlag`" made exact.
A cell still sends at most `4 × (F >> 2) ≤ F`, so depths stay non-negative and water is conserved.

Additions:

- `wetCellCount` (§2.4 item 3) is the number of environment cells with `waterHq > 0` after step 6,
  written once per cadence.
- The ledger books step 1 as rained, step 3 edge transfers as drained, step 5 as infiltrated and
  step 6 as evaporated.
- `runoffFlowFraction` (`tuning.terrain`, schema maximum 0.5, runtime `flowQ8 =
  Math.round(f × 256)` at init) is accepted. `(ΔL × 128) >> 10` stays far below 2^31 for any
  Uint16 levels.

### 3. Per-cadence amounts (EN§11.1): confirmed, with an overflow-safe form

The stateless formula is right and needs no hash or save word: with `A` in milli-hq per game hour
and 6 cadences per game hour, the per-cadence amounts sum exactly to `A / 1000` hq per game hour.
But its int32 claim holds only for `A ≤ 357,913` (about 89 mm per game hour). The schemas allow
more: `rain.fullIntensityMmPerGameHour` up to 100 (A = 400,000) and `infiltrationMmPerGameHour`
up to 200 (A = 800,000). ADR-002 §1 makes flooring division exact below 2^31. **S-TER uses the
split form**, which is equal for every `A` and keeps every product below 2^31:

```ts
// at init, per rate: A = Math.round(mmPerGameHour * 4000); q = Math.floor(A / 6000); r = A - q * 6000;
// per cadence, n = Math.floor(tick / 50), m = n % 6000:
amount = q + Math.floor(((m + 1) * r) / 6000) - Math.floor((m * r) / 6000);
```

The rain rate of an event is `fullIntensityMmPerGameHour × intensityFraction`, converted once when
the event is loaded. A unit test checks that 6,000 consecutive cadences sum to exactly `A` hq for
`A` in {0, 1, 1,599, 5,999, 6,000, 400,000, 800,000}.

### 4. WALL foundation through the cap hook (EN§11.2): confirmed

`surfaces.WALL.capMaterialId` 8 (BEDROCK) with `capDepthCm` 100 uses the §2.3 field ("an ADR-006
§3.1 material id or none") and the §2.5 hook as written; no ADR rule changes. BEDROCK's ADR-006
§3.1 properties (not passable, not diggable, anchors) are what a footing needs. The table's note
"outside the section and padding" describes where the generator puts it, not a rule that it may
appear nowhere else. `stoneBonus` keys on STONE only (`packages/sim/src/climate.ts`), so the
footing is not warm, as EN§11.2 intends.

Conditions for S-TER:

- Widening `capDepthCm`'s schema maximum 32 → 200 is a range change, not a shape change: no
  `schemaVersion` bump for it (the roofed flag of §1 bumps surfaces anyway).
- The hook clamps the cap to the section: rows `0 … min(capDepthCm, D) − 1` (ADR-006 §2,
  `D` ≤ 200).
- Accepted cosmetic gap: the nest view and cell info will label the footing "Bedrock"
  (`nest.material.bedrock`) in near-black. A "foundation" label would need a material id or a
  view rule; not in ENV.
- The bin and bench WALL discs getting the same column is accepted (EN§11.2).

### 5. `soilVariant` on terrain rules (EN§11.3): confirmed

An optional `soilVariant` that names one of `soil.variants[].name` is consistent with G9 (the pick
is a pure function of the seed, draw `TERRAIN_KEY + 7 × 2^24`) and with §2.6: picking before stage
3 moves no draw, a skipped rule draws nothing, and every rule keeps the draw keys of its file
index. The biome `schemaVersion` 1 → 2 for all four files is required by §3.3 and ADR-005 §9 (the
loader reads only the current version). Only `env-*` data hashes move; no golden is affected.
Validation as EN§11.3: allowed only when `soil` has `variants`, and the name must exist.

### 6. Other EN§11 items

- EN§11.6 storm-time infiltration (SHORT_GRASS 10, the three litters 10, PAVING 5) and EN§11.4
  (A1–A4e, the dry-spell windows) are data values inside existing fields: no ADR conflict.
- EN§11.6 "area-weighted infiltration plane" is deferred to M3.2 as proposed; it would change
  §2.4 item 5 and needs an addendum then.
- EN§11.7 row 7 is replaced by §1 above: `roofedFlag` in `surfaces.json`, not a FLOOR rule and
  not the infiltration fallback.

### 7. S-TER checklist from this addendum

| # | Item | Kind |
| --- | --- | --- |
| 1 | `roofedFlag` in `surfaces.schema.json` and `surfaces.json` (FLOOR `true`), surfaces `schemaVersion` 2 | data, schema |
| 2 | Rain in skips roofed `dominant` cells | sim |
| 3 | EN§11.1 cadence order, edge drain, `wetCellCount` and ledger booking as §2 | sim |
| 4 | Split-form per-cadence amounts (§3) with the sum test | sim |
| 5 | WALL cap BEDROCK 100, `capDepthCm` maximum 200, cap clamped to `D` | data, sim |
| 6 | `soilVariant`, biome `schemaVersion` 2 in all four files, steppe SAND rule split | data, schema |
| 7 | Legacy and M2 hashes unchanged (`legacy-canonical.json` test and the four goldens) | gate |

---

## Addendum 2026-12-11: S-TER as built (developer, lane `s-ter`)

Lane S-TER built the sim side of this ADR on main `1b3d757`. Checklist of the "S-TER pre-build
rulings" (items 1 to 7) and the lane scope, then where the code reads the ADR in one of several
ways, then the numbers. Worker streaming (W-TER), the renderers and the client tables are not part
of it; `Colony.terrain.view()` is the accessor W-TER reads (below).

### 1. What exists

| Item | Where | Notes |
| --- | --- | --- |
| §6.2 first: the legacy hashes as literals | `packages/tools/src/legacy-hashes.test.ts` (first commit, before any behaviour change) | trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`, m1-colony seed 3 `f04fd50efbf24d3e`, m2-nest save `f5f58ad588508c68` and continued `eb1d6661ad7a9fc3`; `legacy-canonical.json` stays green. None moved. |
| Data rulings (checklist 1, 5, 6; EN§11.7 rows 1, 4, 5, 6) | `packages/data` | `roofedFlag` (FLOOR only), surfaces and the four biome files `schemaVersion` 2 (min and max 2: the loader reads only the current version), WALL cap BEDROCK 100 cm, `capDepthCm` maximum 200, storm infiltration (SHORT_GRASS and the three litters 10, PAVING 5), `tuning.terrain.runoffFlowFraction` 0.5, `soilVariant` on terrain rules, steppe SAND split in two (loess 0.06, sand 0.6). The dry-spell days were already 7 and 7. |
| Runtime tables | `sim/src/runtime/terrain.ts` | per-kind byte tables (walk Q8, blocks, nest site, roofed, cap, cover, heat, height profile, split infiltration), the 256-entry slope table, `hq` depths, the split evaporation and rain rates, `flowQ8`, the drowning hazard per visit. `loadRuntime(bundle, id, { seed })` needs the seed for a biome scenario. |
| Soil variant and overrides (G9, G6) | same file | `pickSoilVariant` (draw `TERRAIN_KEY + 7 x 2^24`, cumulative integer weights), `biomeTuning` (biome overrides, then the variant's, which win; the biome's `temperatureC` replaces `m1TemperatureC`), `biomeScenario` (the biome's soil block in place of `soil`). |
| Material merge (G8) | `runtime/materials.ts`, `soil.ts` | `loadMaterials(m, period, materialsEnv)` for biome scenarios only; a soil band carries its material ids, so LOESS 10, THATCH 9 and GRAVEL 11 can be drawn. Legacy bands draw ids 1 to 4 as before. |
| Generator (§2.6, G1 to G4) | `terrain/generate.ts` | stage 1 octaves and the G3 steps (draw stage 6), stage 2 basins, stage 3 rules in file order (`noise`, `scatter`, `rect`, `line`, `joints`, `soilVariant` gate), stage 4 water bodies, stage 5 derived planes, `canopyQ8` (G2), object list, static digest. |
| Piles (G1) | `terrain/piles.ts` | distance rules and piles at trunks (`nearKind`), on free cells. |
| Runtime (§2.4) | `terrain/sim.ts` | `scaleSpeed`, `sweep`, `runoff`, `allowDeposit`, `drownVisit`, `siteOk`, `nearestSite`, the puddle record, `view()`. |
| Amounts | `terrain/amount.ts` | the architect's split int32 form; the test sums 6,000 cadences for A in {0, 1, 1,599, 5,999, 6,000, 6,001, 123,457, 359,999, 400,000, 800,000} and checks every product stays below 2^31. |
| Cap hook (§2.5, ruling 4) | `terrain/cap.ts` | called at section fill: prebuilt rows (`addM2Nest`) and the founding dig (`FoundingSystem.#startDigging`). |
| TERRAIN section, tag 13 | `terrain/section.ts`, `HashTag.TERRAIN` | words as §2.7: format, Tw, Th, Ew, Eh, digests A and B, `wetCellCount`, ledger (4 x Amount64), dropped deposits, 2 x 64 puddle words, `waterHq` packed two per word. Section version 1. A digest that differs from the regenerated planes is refused by `read`, which the save reader reports as `corrupt` with tag 13. |
| Hooks | `ants.ts` (`#move`: speed, sweep, deposit drop), `physiology.ts` (`surfaceHook`), `founding.ts` (`applyNestSite`, landing fallback, cap), `water.ts` (`pondLevelRows(tick, row)`), `scenario.ts` (installer, `Colony.terrain`, hash section, runoff in the ENV system), `soil-systems.ts` | Every terrain branch is skipped when `Colony.terrain` is null. |
| Tools | `tools/src/terrain.ts`, `bench.ts`, `cli.ts` | `fm terrain <env-scenario> [--seed N] [--pgm out]`, `fm bench-pair <baseline> <variant> [--rain]` (ABBA, median of the rounds, load average printed), `fm bench ... --rain`, and `fm run` / `fm save` / `fm load` / `fm replay` run `env-*` as they are. |
| Biome id drift test | `sim/src/terrain/biome-ids.test.ts` | `BIOME_IDS`, `biomeIndexOf` and `FeatureKind` against the data biome files, `ENV_SCENARIOS` and the surface kinds, which P3 deferred. |

### 2. Where the ADR or the rulings left room (decisions)

1. **The pond.** WATER cells are lowered by `pondDepthMm`; an environment cell with WATER cells
   starts filled to the highest pre-lowering height of its WATER cells (`waterHq = rim - groundHq`),
   booked as "rained" in the ledger. Water-dominant environment cells do not evaporate, so a pond is
   permanent; its edge cells do. `wetCellCount` counts every environment cell with water, ponds
   included, as §2.4 item 3 words it; the per-ant read is one byte (`waterHq[e]`) and skips at once
   on a dry cell, so the garden and urban worlds, which hold a pond or a puddle at all times, pay
   almost nothing for it.
2. **Rain intensity.** The runoff reads the EVENTS rain state: rate `A = (rainFullA x intensityQ8
   + 128) >> 8` milli-hq per game hour (`intensityQ8 = round(fraction x 256)`), then the split
   form of that `A`. For one event this is the value "converted when the event is loaded" up to the
   Q8 rounding; overlapping events use the larger intensity, as `RainState` already does.
3. **Noise rules** (`mode: noise`, which the ADR leaves open): a lattice of 24 cells (48 cm, *des*)
   with 8-bit draws, bilinear with the integer smoothstep. The threshold comes from a histogram so
   that exactly `coverFraction` of the **eligible** cells (in the region, in `over`) are covered;
   EN§11.3 words the sand rule that way ("60 % of the ground left"). Draw index `ruleIndex x 65,536 +
   lattice index`.
4. **Placement geometry.** Scatter positions are uniform in the region (an ellipse redraws up to 4
   times), sizes and heights uniform in their ranges, capsules run from the point along a 12-bit
   angle. Cells are covered when the distance from the cell centre to the capsule axis is at most
   the radius, in half-cm integers. A dome or cylinder kind raises the height by `h x sqrt(1 - d^2 /
   r^2)` (integer square root, Q8). `line` rules are rects with gaps spread one per equal part of
   the length (so gaps never overlap); each wall segment between gaps is one object. `joints` are
   1-cell lines on both axes every `jointSpacingCm` from the region's corner. Object `variant` is
   the low byte of a dedicated draw.
5. **Derived planes.** `coverQ8` = the mean of `round(coverFraction x 256)` (capped at 255), `heatQ8`
   = the mean of `heatOffsetC x 8` (so 1/8 degree, which fits Uint8 up to 31 C; the ADR calls it a
   class), `canopyQ8` = `round(canopyShadeFraction x 256)` at the environment cell centre, later
   regions win. None has an effect before M3.1.
6. **Piles.** Draws are `rand(seed, WORLDGEN, 0, ruleIndex x 256 + k, j)` with `j` from 4, because
   the founders use draws 0 and 1 of the same entity range. A distance rule tries 8 draws (distance,
   angle) from the biome entrance and keeps the first that lies in its region on a free cell clear of
   the other piles; then the first free cell in scan order inside the region, then anywhere. A
   `nearKind` rule walks the object list and puts the pile on the first free cell of rings of 8 cm
   steps and 16 points, east first, counter-clockwise, starting at the disc edge. Biome piles are
   used only when the scenario lists none (`bench-20k-terrain` keeps its fixed piles), and the biome's
   default rain events only when the scenario lists no rain event.
7. **`nestSite` refusal** is in `FoundingSystem.applyNestSite`, at the intent's apply tick, and not in
   `validate-intent.ts`: that file is pure and has no terrain, and the check must see the water of
   that tick. A refused intent is logged and ignored, as the spacing refusal is. A queen that is
   given no site digs at the nearest valid site (rings of 4 cm steps) instead of where she stands.
8. **Cap hook order.** The founding cap runs after the shaft column and the anchor are chosen. The
   columns of the dig (`col - 1` to `col + chamberWidth`) are exempt, so a stone beside the site cannot
   cap the dig. `ruleSurfaces` now allows a cap on a blocking kind for WALL only.
9. **Puddled entrance.** The runoff pass records, per nest row, the tick the main entrance's cell
   first held more than `entranceFloodDepthHq` while the entrance was OPEN, and the tick it drained
   (the section keeps 64 rows as §2.7 counts). `WaterSystem.pondLevelRows(tick, row)` is the larger
   of the rain's level and that row's puddle level. This is the reading of "the later of the rain and
   puddle intervals" that never lets one source cancel the other: when the rain has drained, a puddle
   that still stands keeps the clay rows wet.
10. **Surface drowning** is drawn at the physiology visit of a surface worker standing in water deeper
    than `waterBlockDepthHq` (key `systemKey(PHYSIO, 2)`); queens are not drawn. The cause is
    DROWNING.
11. **Sweep.** The world edge stays the caller's clamp; a cell outside the grid is not "blocked" for the
    sweep. The surface sweep runs only when a blocking kind exists or water stands, and only on steps
    that cross a terrain-cell boundary.
12. **`sim.terrainView()`** is `colony.terrain.view()`: `Sim` knows no colony. The view is one object
    with getters (`tw`, `th`, `ew`, `eh`, `heightHq`, `feature`, `waterHq`, `objects`, `objectCount`,
    `digestA`, `digestB`, `wetCellCount`, `generation`, `biomeId`, `variantName`). `generation` is the
    counter for the 2 Hz water stream; it is bumped when the plane changes and on a save read, and it
    is neither hashed nor saved.
13. **Runtime and seed.** A biome runtime belongs to one seed (the variant picks the soil block and
    the overrides), so `loadRuntime` needs `options.seed` and `createScenarioSim` refuses a runtime
    loaded for another seed.

### 3. Hashes

The four legacy hashes above are unchanged, the 28 `legacy-canonical.json` digests are unchanged and
no sidecar was regenerated: `pnpm golden:update` was **not** run. Only `env-*` data hashes moved
(surfaces and biome `schemaVersion` 2, the values above). The digest of each biome at seed 7 is
pinned in `sim/src/terrain/terrain-digests.json`: garden `9f15664868ad5822`, forest floor
`2db873fcb7becf2a`, steppe `611411d359e3565c`, urban `7372d55027c29839`. The `env-garden` golden
log is E-ENV's.

### 4. Numbers (`fm terrain <scenario> --seed 7`, heavy default event, ledger exact in all four)

`fm terrain` runs the biome's heaviest default event on the water grid (rain at that event's
intensity for its length, then dry weather, ledger checked at every cadence). "Puddle" is an
environment cell (16 cm) with at least 2 mm of water that was dry at tick 0, so the garden pond is
not counted. One cadence is 10 game minutes.

| Biome, seed | Event | Peak puddle cells | Deepest | No 2 mm puddle left after | Left at the edge | Ledger |
| --- | --- | --- | --- | --- | --- | --- |
| garden, 7 | day 13, 0.3 days, intensity 1 | 256 of 1,444 (152 on the PAVING path, 86 on lawn, 10 bare) | 19.5 mm | 18 cadences = 3.0 game hours | 0.6 % | exact |
| forest floor, 7 | day 13, intensity 0.75 | 79 of 3,969 | 27.5 mm | 32 cadences = 5.3 h | 0 % | exact |
| steppe, 7 (sand variant) | day 16.6, intensity 1 | 985 of 3,969 | 34.5 mm | 32 cadences = 5.3 h | 0.4 % | exact |
| steppe, 1 (sand variant) | same | 928 of 3,969 | 28 mm | 28 cadences = 4.7 h | 0.5 % | exact |
| steppe, 2 and 3 (loess variant) | same | 3,105 and 3,047 of 3,969 | 88.8 and 66.5 mm | 70 and 65 cadences = 11.7 and 10.8 h | 2.3 and 1.9 % | exact |
| urban, 7 | day 16.5, intensity 1 | 1,330 of 1,444 | 97.3 mm | 232 cadences = 38.7 h | 0 % | exact |

Reading against EN§11.7 row 9: the forest ponds in pits and hollows only (2 %, EN probe 1 %); the
garden ponds on the path (as intended) and on lawn hollows (86 cells; the EN probe found 16 to 28 on
its own relief, so this generator's hollows are a little wetter); the steppe's mixed result (loess
78 %, sand 25 % of the cells) brackets the EN probe's 89 %. **The urban courtyard dries in 1.6 game
days, not "within 1 game day" (EN row 9, probe 12 to 24 h).** The cause is the tail: PAVING takes
5 mm per game hour, the rain was 86 mm, and a level step under 2 mm between cells does not move
(`runoffFlowFraction` 0.5, EN§11.1), so the last hollows go by infiltration alone. That is a value
question for the balance pass (PAVING 5 is inside its 3 to 8 range), not a code error; the numbers
were not changed here. The `ledger exact` column is the `Σ water + out = in` test at every cadence.
Generation, warm: garden and urban about 19 ms, forest floor (1,000 cm) about 72 ms; first call in a
fresh process (cold JIT) 60 to 140 ms.

### 5. Performance

**The host was not idle, so the paired numbers below are not a result and the +0.5 ms gate is not
claimed as met or missed.** Every run had a load average of 1.8 to 2.4 on 8 cores, with the
`m3-speed-a` and main-repo lanes running node benchmarks beside it (checked with `ps`); the
baseline alone moved by 17 to 22 ms between rounds. `fm bench-pair` (new) measures each side in a
fresh process, ABBA, median of 3 rounds, and prints the load; a rerun on an idle host is still due.

| Measurement (20,000 adults, 1,500 warm-up and 1,000 measured ticks) | Rounds (delta, ms) | Median delta | Per-phase median delta (ms) |
| --- | --- | --- | --- |
| `bench-20k-terrain` against `bench-20k-nest`, dry | +1.16, +5.44, +2.05 (baseline 18.0, variant 20.0 ms) | +2.05 ms | decision +1.64, movement +0.59, physiology +0.19 |
| same, rain forced on | +0.50, +3.87, +4.40 (17.7 and 21.6 ms; worst tick 90.6 against 89.7 ms) | +3.87 ms | decision +1.98, movement +0.90, interactions +0.72 |
| control: `bench-20k-terrain` against itself with the terrain systems off (`noTerrain`), dry | +4.54, +0.27, -2.72 (20.5 and 21.5 ms) | +0.27 ms | decision -0.47, movement +0.79 |
| control, rain forced on both sides | +0.99, +5.34, +5.50 (19.0 and 23.2 ms; worst tick 104.9 against 73.2 ms) | +5.34 ms | decision +2.30, movement +1.45, interactions +0.79, physiology +0.33 |

What the phases say. The decision phase moves with the terrain although no terrain code runs in it:
ants walk slower on turf and plants (0.85 and less), avoid water and lose trail marks that fall on wet
cells, so more of them are searching. That is a change of behaviour that the ADR's per-component
budget (§7) does not count and that grows in rain. The movement phase is the code: +0.6 to +0.9 ms
dry under load. The per-component cost in isolation (a tight loop under `tsx`, 10,000 surface movers,
best of 40, same loaded host; not committed): speed factors 0.26 ms, sweep at one step in seven
0.09 ms, deposit check 0.07 ms, runoff pass 0.07 ms per 50 ticks (0.0014 ms amortised), which is
**0.42 ms dry** against the §7 budget of 0.43 ms for those lines (0.15 + 0.15 + 0.1 + 0.02 + 0.01); with every environment cell under
10 mm of water (the worst case) speed 0.43, deposit check 0.22, runoff 0.25 per 50 ticks: 0.74 ms.
The TERRAIN section is 867 words at 600 cm (38 x 38 environment cells), hashed every 100 ticks. If an idle-host rerun shows
more than +0.5 ms, the first thing to try is one packed per-cell word for feature and grade (two
loads instead of three in `scaleSpeed`), which costs 2 bytes per terrain cell.

Allocation: `zero-alloc.test.ts` gained `env-garden` and `bench-20k-terrain` with the rain clock
forced on (water stands, the wading, sweep, deposit drop and runoff all run), with the existing
bounds (median under 300 bytes per tick, p90 under 3,000), and a mutant (5,000 small objects per
tick on `bench-20k-terrain`) that still fails the median bound. Both pass.

### 6. Left for later lanes

- W-TER reads `colony.terrain.view()`; the `terrain` message is the P3 codec, the sim does not send.
- `packages/app/src/client/scenario-table.ts` has no `env-*` rows yet (UI-3D, ADR-012 3.3).
- The report-only emergence variant on garden terrain (§8) is not built.
- CI does not run `fm bench-pair` yet; the command exists and prints the load average.
- Seasonal piles, calendar effects, the area-weighted infiltration plane and the M3.1 temperature
  model stay where EN§11.4 and §11.6 put them.

## Addendum 2026-12-11: terrain sim budget ruling (architect, lane `arch-ter-budget`)

Rulings on the S-TER cost, checked against main `6f7fe51`. Where this addendum and §7, §10, Summary
row 9 or the "S-TER as built" addendum differ, this addendum wins.

**Inputs.** The lead's idle-host runs of 2026-12-11: 20,000 adults, `fm bench-pair`, median of 5
ABBA rounds, load 0.2 to 1.2, dry:

| Pair | Baseline, variant (ms) | Median delta | Phase deltas (ms) |
| --- | --- | --- | --- |
| A: `bench-20k-nest` against `bench-20k-terrain` | 14.96, 17.99 | +2.93 | decision +2.06, movement +0.74, physiology +0.22, interactions +0.07 |
| B: `bench-20k-terrain --baseline-no-terrain` against `bench-20k-terrain` | 16.62, 17.84 | +1.29 | decision +0.34, movement +0.74, interactions +0.09, physiology +0.07 |

Also the S-TER component timings on a busy host (as built §5): speed 0.26, sweep 0.09, deposit
check 0.07, runoff 0.0014 ms amortised.

### 1. What the budget compares

**Decision.** The +0.5 ms budget is the **same world with the terrain off and on**: pair B,
`fm bench-pair bench-20k-terrain bench-20k-terrain --baseline-no-terrain`. It is not measured
against `bench-20k-living` or `bench-20k-nest`. §7, §10, Summary row 9 and the plan's ENV gate line
read this way from now on.

Why:

- **Not living.** `bench-20k-terrain` is `bench-20k-nest` plus `biome: garden` and one rain event
  at game day 1 (`packages/data/src/scenarios-env.json`; the event falls after the 2,500 measured
  ticks). Against living it would carry the nest's own miss (+3.2 ms, ADR-003 addendum item 12),
  which M3-SPEED owns. §7 named living because the ADR was written before the bench scene was built.
- **Not nest.** The two scenes also differ in the soil block. A biome scenario takes the biome's
  soil (`biomeScenario`, as built §1): garden has 6 stones per m², roots, clay bands and
  groundwater at 150 cm; `bench-20k-nest` has plain topsoil with no stones and groundwater at
  300 cm. `noTerrain` keeps the biome runtime and only sets `Colony.terrain` to null
  (`packages/sim/src/scenario.ts`, `installTerrain`). So A minus B, +1.64 ms (decision +1.72),
  is the cost of the garden soil in the nest, not of the terrain. This is found by elimination and
  not profiled. It is real cost for every `env-*` world with a nest. M3-SPEED owns it (§5 below).
- **Same world off/on** is the only pair that moves one thing. It counts the terrain code and the
  terrain's nest coupling (stone caps, puddled entrance), and nothing else.

**Behaviour change counts, on its own line.** Terrain makes ants walk slower on turf, avoid water
and drop trail marks on wet cells. More of them search, so the decision phase costs more although
no terrain code runs there. The player pays that time, and M4's 25 ms for five colonies is a
whole-tick budget, so it must count. But it moves with the design values (walk factors, relief,
rain) and not with the code. Mixing it into the code budget would turn a balance change into a
performance failure. The §7 rows are all code items, so the +0.5 ms was always meant as code cost.

The ENV sim gate is therefore three numbers from pair B, dry, idle host (1-minute load below 1.5,
quoted), median of 5 ABBA rounds:

| Line | Phases | Target | Measured (B) | State |
| --- | --- | --- | --- | --- |
| **Code** | movement + physiology + environment (where terrain code runs) | **≤ +0.5 ms** | +0.81 | **missed by 0.31** |
| Behaviour | decision + interactions (no terrain code) | ≤ +0.5 ms | +0.43 | met |
| Total | whole tick | ≤ +1.0 ms | +1.29 | missed by 0.29 |

Rain: the same three lines with `--rain` on both sides; Code ≤ +1.0 ms mean, Total reported. The
§7 "worst tick during rain ≤ +1.0 ms" is dropped. The worst tick of these benches is 70 to 105 ms
(as built §5) and is set by other events, so a 1 ms bound on it cannot be measured. The worst tick
is reported.

### 2. A fix lane is required: `ster-perf`

The code line misses by 0.31 ms and the total by 0.29 ms. That is not accepted as is. Movement is
+0.74 ms in place against 0.42 ms in a tight loop, so most of the gap is memory traffic: each surface
mover reads `feature`, `gradX`, `gradY` (and `heightHq` and `waterHq` when wet) at a random cell,
each a separate array. The garden pond keeps `wetCellCount` above 0 at all times (as built §2
item 1), so the "zero when dry" guard of §2.4 item 3 never fires in garden or urban. Every water
read in `scaleSpeed`, `allowDeposit`, `#blocked` and `drownVisit` runs on every call.

**Target:** Code ≤ +0.5 ms and Total ≤ +1.0 ms on pair B, dry, as §1. Aim for Code ≤ +0.4 ms,
because the measurement noise is about ±0.1 ms.

**Owner:** developer, sim lane `ster-perf`. It owns `packages/sim/src/terrain/**`,
`packages/sim/src/runtime/terrain.ts`, the drown-hook lines in `scenario.ts` and `physiology.ts`,
`tuning.terrain` in `packages/data`, and `packages/tools/src/bench.ts`. **It does not edit
`ants.ts`.** Every idea below fits inside `TerrainSim`. If one needs `ants.ts` after all, that idea
waits until M3-SPEED-B has merged.

**Hash rule.** Ideas 1 to 4 must give the same result bit for bit. The four legacy hashes and the
`env-*` behaviour stay unchanged; a test runs `env-garden` for 3,000 ticks with the rain clock forced on
(as the zero-allocation probe does) and compares the state hash with main. The static digests in `terrain-digests.json` stay unchanged.

Ideas, ranked by expected saving per unit of work. Measure each with pair B and stop when the target
is met. The savings are estimates, not measurements.

| # | Idea | Where | Expected | Notes |
| --- | --- | --- | --- | --- |
| 1 | **One packed static word per terrain cell.** A Uint32 plane: bits 0 to 8 the cell's `walkQ8` (the kind's factor, up to 320), bits 9 to 16 `gradX`, bits 17 to 24 `gradY`, bit 25 `blocks`. `scaleSpeed` reads one word in place of `feature`, the `#walk` table, `gradX` and `gradY`; `#blocked` reads its static part from the same word. Built at load after stage 5. The `gradX` and `gradY` Int8 planes are dropped (they are derived and not in the view). | `terrain/planes.ts`, `generate.ts`, `sim.ts` | −0.15 to −0.25 ms | Three random reads become one. `feature` and `heightHq` stay as they are, because the view, the digest and the generator use them. Memory: +2 bytes per cell. |
| 2 | **Per-environment-cell "clear" byte.** After each runoff pass, and at load, set a byte per 16 cm cell: 1 when neither the cell nor its 8 neighbours holds a blocking kind or water deeper than `waterBlockDepthHq`. `sweep` returns at once when the start cell is clear. Assert at init that the longest step (top speed × the largest `dt`) is shorter than one environment cell. | `sim.ts` (`sweep`, runoff) | −0.05 to −0.1 ms | Most of the garden is lawn, so most crossings skip the DDA. The byte is derived: not hashed, not saved, rebuilt on save read. About 1.4 K cells at 600 cm, 35 K at 30 m, once per 50 ticks. |
| 3 | **Wet test per environment cell, not per world.** Keep a derived bit "has water" per 16 cm cell (or test `waterHq[e]` first, as now), and drop the `wetCellCount` guard as the only gate. In `scaleSpeed`, reuse the environment index for the wade test; in `allowDeposit`, test `waterHq[e]` before the height read. | `sim.ts` | −0.03 to −0.06 ms | Lets the dry part of a garden with a pond pay as if dry. |
| 4 | **Drown hook only in deep water.** The physiology hook is a closure called at every surface worker visit. Replace the call with an inline test of a derived per-environment-cell "deep water" byte (set in idea 2's pass) at the ant's cell, and call `drownVisit` only when it is set. | `sim.ts`, the hook lines in `scenario.ts` and `physiology.ts` | −0.03 to −0.07 ms | A world-wide count does not work as the gate: the garden pond is always deep. |

Rejected:

- **Walk × slope per heading octant** (§12 risk 3). 8 bytes per cell is 18 MB at 30 m, over the
  memory budget, and the octant rounding changes the speed. Idea 1 gets most of its gain without
  both costs. Risk 3's response is replaced by idea 1.
- **Speed factor on a cadence** (recompute every N ticks and cache per ant). It needs a per-ant
  column (entity layout bump, ADR-003) or a scratch column that a save does not hold, so
  save-continue (ADR-007 §7) would differ. It also changes behaviour.
- **Lower walk factors or less relief to cut the decision phase.** That is a design question for
  ENV-C, not a performance fix. Behaviour is within its line.

**Memory.** Idea 1 adds 2 bytes per terrain cell. The §7 bound "sim terrain ≤ 12 MB at 30 m" is
raised to **≤ 16 MB at 30 m** (about 11.3 MB today plus 4.5 MB). ENV worlds are at most 12 m
(owner answer E8), where the planes are under 3 MB. The spec's 600 MB total is not at risk.

**If ideas 1 to 4 fall short**, the lane stops, reports pair B, and the architect writes an
addendum. The owner then chooses between accepting the gap (it counts inside M4's 25 ms) and
moving the rest into M3-SPEED's WASM step. A miss does not block any lane except E-ENV.

**Order against M3-SPEED-B** (the LEAVE/UNLOAD steer cadence in `ants.ts`, ADR-006 addendum
"M2 exit re-review" D1):

- The files do not overlap: `ster-perf` stays out of `ants.ts`, M3-SPEED-B stays out of
  `terrain/**`. The code may be written in parallel.
- **Benchmarks may not run at the same time.** Two bench lanes on one host spoiled the S-TER
  numbers (as built §5). The lead gives the host to one lane at a time.
- Either may merge first. The second rebases and repeats its paired bench. M3-SPEED-B moves M2
  hashes and runs the F12 rule (ADR-006 addendum "M2 exit re-review"); `ster-perf` moves no hash.
- `ster-perf` must merge before E-ENV pins the `env-garden` golden. Its ideas are hash-neutral, so
  this is for the gate, not for the hash.
- M3-SPEED-B changes the nest scene on both sides of pair B, so it does not move the terrain delta
  by itself. M3-SPEED should report pair A as well, because the garden-soil cost (+1.64 ms) is nest
  cost and belongs to it.

### 3. Wave-2 client lanes: go

W-TER, R2D-TER and R3D may run now, in parallel with `ster-perf`. Nothing in this ruling changes
their contract:

- the P3 messages `terrain` and `water` (format 1) are unchanged;
- `colony.terrain.view()` keeps its getters and types (as built §2 item 12). `feature` stays a
  Uint8Array and `heightHq` a Uint16Array. `ster-perf` may add derived planes but may not change
  or remove a view getter. The grade planes it drops are not in the view.

There is no reason to stop them. The only shared resource is the host: client e2e runs make
benchmarks noisy, so `ster-perf` measures while no browser suite runs.

### 4. Two S-TER deviations

**4a. Design constants in code.** The rule (CLAUDE.md "Tunables live in `packages/data`") is for
values that shape the world or the behaviour. A constant that only says how a search walks is code.

| Constant | Where | Ruling |
| --- | --- | --- |
| Noise-rule lattice, 24 cells (48 cm) | `generate.ts` `NOISE_SPACING_CELLS` | **Rejected as code; move to data.** It sets the patch size of every noise rule, which is the look of sand, moss and litter patches: a design value (*des*, as built §2 item 3). Add `tuning.terrain.noiseLatticeCm` = 48 (even, 8 to 256, validator and `Cm` suffix). `tuning.terrain` is hashed only by biome scenarios (`ENV_TUNING_SECTIONS` in `packages/data/src/canonical.ts`), so no legacy hash moves. With the value 48 the static digests stay as pinned. ENV-C owns the value afterwards. Done in `ster-perf`. |
| Pile ring search, 8 cm steps, 16 points | `piles.ts` `ringSearch` | **Confirmed in code.** It only finds the first free cell near a trunk. The pile's intended place is in the data (`nearKind`, the region). Keep it as a named constant in `terrain/constants.ts` with a comment citing this addendum. |
| Nearest valid nest site, 8 cm steps, 16 points | `sim.ts` `nearestSite` (2,048 pu) | **Confirmed in code**, same reason. Correction: as built §2 item 7 says 4 cm steps; the code steps 2,048 pu, which is 8 cm. The code is right; the text is corrected here. |

**4b. `nestSite` refusal in `FoundingSystem.applyNestSite`.** **Confirmed.** §2.5 asks for the
water depth "at the intent's apply tick", which only the apply step knows. `validate-intent.ts` is
pure and has no terrain, and it already leaves the spacing check to the apply step (its
`nestSite` case says so). A refused intent stays in the input log and is ignored on replay as well,
so determinism holds. §2.5 is amended: the terrain refusal is at apply, and there is no refusal
reason string `site: surface`, because apply-time refusals have no reason channel. The player sees
the queen go on walking. If UI-3D wants to grey out bad sites before the click, it needs a per-kind
`nestSiteFlag` table on the main thread, which cannot import `data`. That is a protocol change
through the architect (a list beside `BIOME_IDS`), not part of ENV unless UI-3D asks.

### 5. Consequences

- The ENV exit gate (§10) reads: pair B, dry, Code ≤ +0.5 ms, Behaviour ≤ +0.5 ms, Total
  ≤ +1.0 ms; with rain, Code ≤ +1.0 ms. It is checked on an idle host, not in CI. E-ENV adds pair B
  to the CI bench job as report-only.
- `docs/implementation-plan.md` line "Gates: `bench-20k-terrain` ≤ +0.5 ms over
  `bench-20k-living`" needs the same edit (the lead's file).
- M3-SPEED gains a second scene: `bench-20k-terrain` with the terrain off (pair A minus pair B,
  +1.64 ms) is nest cost under a real biome soil. Its target is unchanged (`bench-20k-nest`), but
  it reports both.
- M4's 25 ms for five colonies now has a known terrain share: about +1.3 ms per colony today, and
  +1.0 ms or less after `ster-perf`.

---

## Addendum 2026-12-11: P3 correction, terrain and water messages (architect, lane `arch-p3-msgs`)

**Omission.** §5 and the P3 addendum above say `FromWorker` gains `{ type: 'terrain'; buffer }`
and `{ type: 'water'; tick; buffer }`. The P3 commit `d44531b` added the codecs
(`packages/protocol/src/terrain.ts`) and `ready.terrain?: boolean`, but not the two union
variants in `packages/protocol/src/messages.ts`. W-TER (lane `w-ter`) could not post them.

**Fix.** `FromWorker` now has, right after `world`:

```ts
| { type: 'terrain'; buffer: ArrayBuffer }              // terrain.ts: encodeTerrain / readTerrain
| { type: 'water'; tick: number; buffer: ArrayBuffer }  // terrain.ts: encodeWater / readWater
```

- **`PROTOCOL_VERSION` stays 6.** Protocol 6 already promised both messages (§5), the wire formats
  and codecs shipped in P3, and no build has ever posted or received a message of either type.
  Adding the TypeScript variants changes no byte of any FLG1 log, save or message, so the goldens
  and their hashes are unchanged. A bump would only refuse protocol 6 saves and logs for nothing.
- **Main thread.** `SimClient.onMessage` (`packages/app/src/client/sim-client.ts`) switches on
  `msg.type` without an exhaustiveness check, so the typecheck passes with no new case; no no-op
  case was added. The 2D and 3D renderer lanes add the `terrain` and `water` cases when they
  consume them. Until then both messages are dropped by the client, which is harmless.
- ADR-004 gets a matching short addendum (§5: protocol changes after P3 are recorded in both).

**Ruling: the water message carries `waterHq` as the sim holds it.** The `Uint16[Ew × Eh]` plane
is the sim's `waterHq` environment plane, row-major, unchanged: water depth above the
environment cell's `groundHq` (§2.2 plane table), in hq. It is not an absolute level and not a
per-terrain-cell depth. This is the intended wire content, because it is the one plane the sim
owns (hashed and saved, §2.7) and every other water quantity is derived from it plus the static
planes the client already has from `terrain`.

How a renderer computes the visible water (2D and 3D the same way, so they agree with the sim's
`waterDepthAt`, §2.6 item 3):

1. `groundHq[e]` is not on the wire. Derive it once per `terrain` send from the height plane, as
   the sim does (`packages/sim/src/terrain/generate.ts`): over the in-world terrain cells of
   environment cell `e` (fewer than 64 at the right and bottom edges), `n` cells with sum `s`,
   `groundHq[e] = floor((s + (n >> 1)) / n)`.
2. Water level `L[e] = groundHq[e] + waterHq[e]` (hq, same unit as `heightHq`).
3. Per terrain cell `c` in `e`: `depth = max(0, L[e] − heightHq[c])`. The cell is wet where
   `depth > 0`; tint it there, with the tint strength from `depth` (deeper is darker, and
   `depth ≥ waterBlockDepthHq` can use the "blocking" shade if the renderer has the value; it is a
   tunable in `data`, so the main thread does not import it: use a fixed visual threshold or leave
   it out).
4. The visible surface height of a wet cell is `L[e]`, not `heightHq[c] + waterHq[e]`: water is a
   flat sheet at the level of its environment cell and fills its low cells first, so shorelines
   follow the fine height map. In 3D draw the sheet at `L[e]` over wet cells (this is §4's
   "`groundHq + waterHq > height`"); in 2D only the tint matters.
5. `wetCellCount === 0` in the header means no water anywhere: skip the pass.
6. Keep only the latest `water` message. If one arrives before the `terrain` of the current run
   (possible on a load, see below), hold it and apply it when `terrain` arrives.

**Ruling on W-TER deviations** (branch `lane/w-ter`, commit `653bb86`, read only).

1. **Edits to `packages/app/src/worker/backend.ts` (optional `readTerrain?(): TerrainSource |
   null`) and `packages/app/src/worker/sim-host.ts` (about 23 lines: `postTerrain`, `pumpWater`,
   `ready.terrain`) outside its listed files: accepted.** §5 gives the worker the encoders' call
   sites, and the only way to reach them is through the backend interface and the host's posting
   loop; both files are in the client lanes' `app` package, which W-TER belongs to, and no other
   open lane owns them now. The method is optional, so the stub and older backends stay valid.
   Record it in W-TER's as-built addendum.
2. **On a load, `terrain` only after `loaded`, not before as well: accepted, as a refinement of
   §5.** §5's "after `world` … and again after `loaded`" assumed two sends; the page resets on
   `loaded`, so a send before it is discarded work (up to several MB at 30 m). The contract is
   now: on a fresh run, `ready` → `world` → `terrain` parts → first `water`; on a load, `ready` →
   `world` → `loaded` → `terrain` parts → first `water`. A client must not wait for `terrain`
   between `ready` and `loaded` when `ready.terrain` is true. Condition: `start(…, paused)` uses
   `paused === true` to mean "this is a load". That is true today (`init` passes `false`,
   `initFromLoad` passes `true`), but it is implicit; W-TER should name the parameter or add a
   comment so a later "start paused" option does not suppress terrain on a fresh run.
3. **Note, not a blocker.** `pollWater` drops the forced first water when called within
   `WATER_MIN_INTERVAL_MS` (500 ms) of a previous send, so the first `water` after a re-send of
   `terrain` can arrive up to 500 ms late, and on a load a `water` from the pre-`loaded` loop can
   precede `terrain`. Rule 6 above makes clients robust to both; W-TER may also reset
   `nextWaterAt` in `terrainParts` so the first water always follows at once.

---

## Addendum 2026-12-11: W-TER as built (frontend-dev, lane `w-ter`)

- `packages/app/src/worker/terrain-stream.ts`: `TerrainStreamer.terrainParts(src)` (parts of at most
  64 chunks, objects in the last part, scratch chunk planes reused) and `pollWater(nowMs, src)`
  (water only when `generation` moved and 500 ms passed; a terrain send resets both gates, so the
  first water follows it at once). `TerrainSource` is structural (the sim's `TerrainView` fits).
  The water message carries `waterHq` as it is.
- `stub-terrain.ts`: hills, a pond whose level steps every 100 ticks, a stone, a log, two trunks,
  covering the stub world; every `StubBackend` (and so stub-v2 and stub-war) streams it.
- Edits outside the listed files, accepted by the architect: `backend.ts` gains the optional
  `readTerrain?(): TerrainSource | null`; `sim-host.ts` sets `ready.terrain`, posts terrain after
  `world` on a fresh init, and after `loaded` on a load (not before it as well), and polls water in
  the loop. `start()` takes `isLoad` for this.
- Sizes, `env-garden` (300 x 300 cells): terrain one part of 308,456 bytes (31 objects), water
  2,904 bytes. Tests: `terrain-stream`, `stub-terrain`, `terrain-host`.

## Addendum 2026-12-11: ster-perf as built (developer, lane `ster-perf`)

Ideas 1 to 4 of the "terrain sim budget ruling" are built, hash-neutral, and **fall short of the
gate**. **Decision 2026-12-12 (owner): the miss is accepted** (Code +0.67 ms, Total +1.11 ms, inside
M4's whole-tick budget) and the branch is merged as a hash-neutral cleanup. The remaining terrain
movement cost (walk-factor read, slope, wading, sweep and deposit checks) is a candidate for the
M3-SPEED WASM step.

### 1. What was built

| Idea | Built as | Files |
| --- | --- | --- |
| 1 Packed static word | `TerrainPlanes.packed: Uint32Array`, one word per 2 cm cell: bits 0 to 8 `walkQ8`, 9 to 16 `gradX`, 17 to 24 `gradY` (signed bytes), bit 25 `blocks`. The `gradX`/`gradY` Int8 planes are gone (`setGrade`, `gradX(i)`, `gradY(i)` accessors). The generator writes the grade bits; `TerrainSim.refreshStatic()` (constructor, and tests that repaint) writes the kind bits from `feature`. `scaleSpeed` and `#blocked` read one word. | `planes.ts`, `generate.ts`, `sim.ts` |
| 2 Clear byte | `#clear[e]`: 1 when the cell and its 8 neighbours hold no blocking kind and no cell where water may stand deeper than `waterBlockDepthHq`. `sweep` returns at once (writing `p[2..4]` as the DDA would) when the start cell is clear **and** the step is shorter than one environment cell on both axes. That test replaces the init assertion the ruling asked for, because the guard holds for any speed and dt. Rebuilt after every runoff pass, after a save read (`section.read`) and at load. Not hashed, not saved. | `sim.ts`, `section.ts` |
| 3 Per-cell wet test | `scaleSpeed`, `allowDeposit` and `#blocked` read `waterHq[e]` first and no longer look at `wetCellCount`. `wetCellCount` stays the hashed census. | `sim.ts` |
| 4 Deep gate | `#deep[e]` = `waterHq > 0 and groundHq + waterHq - minHeight(e) > waterBlockDepthHq` (`minHeight` is the lowest terrain cell of the environment cell, so the byte is a superset of "some cell is deep"). `PhysiologySystem.surfaceGate` / `surfaceGateWidth` carry it; the surface hook is called only for a worker whose cell is set. `scenario.ts` wires `terrain.deepGate` and `terrain.envWidth`. | `sim.ts`, `physiology.ts`, `scenario.ts` |

Also done as briefed:

- `tuning.terrain.noiseLatticeCm` = 48 (schema, generated types, `tuning.json`; an even integer 8 to 192, the evenness checked in `loadTerrainRuntime`), read as `RuntimeTerrain.noiseLatticeCells` by the noise rules. The generated terrain is identical (all four `terrain-digests.json` values pass).
- Named constants `PILE_RING_STEP_PU` (the `nearKind` pile search) and `NEAREST_SITE_RING_STEP_PU` (`nearestSite`), both 2,048 pu = **8 cm**. **Correction of "S-TER as built" §2 item 7: the nearest-site rings step 8 cm, not 4 cm** (the code always did; only the text was wrong).
- Memory: the packed word replaces two Int8 planes by one 4-byte plane, +2 bytes per terrain cell as the ruling said (+4.5 MB at 30 m); the derived environment bytes (`minHeight` 2, `blockEnv`, `deep`, `clear` 1 each) add 5 bytes per 16 cm cell. Under the raised 16 MB bound.

### 2. Hashes

Nothing moved except what the new tuning key forces. The state hash holds the data hash, and
`tuning.terrain` is part of every `env-*` scenario's canonical data (`ENV_TUNING_SECTIONS`), so adding
`noiseLatticeCm` changes the **`env-*` data hash word** (and so their state hashes and any env save)
while the behaviour is the same. Legacy scenarios do not hash `terrain`: trail-toy
`cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`, m1-colony seed 3 `f04fd50efbf24d3e`, the m2-nest
save `f5f58ad588508c68` / `eb1d6661ad7a9fc3` and the 28 `legacy-canonical.json` digests are
unchanged, and so are the `terrain-digests.json` values. `pnpm golden:update` was not run. The
`env-garden` golden is E-ENV's and is not pinned yet.

To prove the behaviour is bit for bit, `terrain/rain-pin.test.ts` was committed **first**, on main
`2df52ed`: env-garden, env-urban, env-forest and env-steppe for 3,000 ticks and `bench-20k-terrain` for
1,800, rain clock forced on, state hash with the data hash zeroed. It passes unchanged on the new
code (`668831830d8041c2`, `ba97b7491aa31862`, `798ea1f0194c62d7`, `f411e3010200d37b`,
`6c4e7fdfde5f54bb`). The first version of the pin, with the data hash in, moved only because of the
new key; that is why the pin zeroes it.

### 3. Measurement (idle host, `fm bench-pair bench-20k-terrain bench-20k-terrain --baseline-no-terrain`, 5 ABBA rounds, dry)

The host was shared with other lanes' tests and browser runs for most of the session (load 9 to 29;
a run at load 9 gave a +0.9 ms delta with a worst round of +45 ms and was thrown away). The numbers
below were taken under the host lock with 1-minute load 1.2 to 1.5.

| Code | Phases | Main `2df52ed` | ster-perf 1 to 4 | Target |
| --- | --- | --- | --- | --- |
| Code (movement + physiology + env) | 0.700 + 0.068 + 0.001 | **+0.77 ms** | **+0.67 ms** (0.647 + 0.020 + 0.002) | ≤ +0.5 |
| Behaviour (decision + interactions) | 0.254 + 0.078 | +0.33 ms | +0.39 ms (0.274 + 0.114) | ≤ +0.5 |
| Total | | **+1.13 ms** (16.63 and 17.79 ms) | **+1.11 ms** (16.59 and 17.67 ms) | ≤ +1.0 |
| Rain (`--rain`), Code | | not measured | +0.77 ms (0.718 + 0.044 + 0.006); total +1.51 ms | Code ≤ +1.0 met |

Rounds, ster-perf dry: +1.11, +1.60, +1.15, +0.79, +0.58 ms (median +1.11); main: +1.36, +1.07, +1.26,
+1.13, +1.03 (median +1.13). The saving is about 0.1 ms of Code (movement −0.05, physiology −0.05, the
drown hook), which is inside the ±0.1 ms noise of the pair. **The Code line is missed by 0.17 ms and the
Total by 0.11 ms.** The Behaviour line is met and unchanged by design.

A second method, written because the pair is so load-sensitive: two sims (terrain on and off) in one
process, stepped tick by tick alternately, per-tick medians (not committed). At load 1.1 to 1.9 it
gave Code +0.60 and +0.69 on main and +0.55 and +0.50 with the four ideas, Total +0.53, +0.71 against
+0.51, +0.30. It reads lower than the pair for both versions (one process shares the caches and the JIT),
so it is not the gate; it agrees that the gain is 0.1 ms.

Where the remaining cost sits, by turning single pieces off on the idle host (the interleaved method,
Code delta, 600 ticks, two rounds): everything on +0.47 to +0.58; `scaleSpeed` returns `s` +0.17;
walk factor only +0.38; walk and slope +0.48; sweep never called +0.38 to +0.42; deposit check never
called +0.32 to +0.37. So the walk-factor read is about 0.2 ms (one random read of a 360 KB plane per
mover, memory-bound), the slope about 0.1, the wading test about 0.1, and the sweep and the deposit check about
0.1 each. Everything left is one load per mover per piece; what remains of the ruling's list (walk × slope per
heading octant, a speed factor on a cadence) is rejected there.

### 4. State

Ideas 1 to 4 are measured as one (the intermediate states were not benchmarked in isolation: the host
lock queue made each pair take 10 to 40 minutes). Micro timings of `TerrainSim` calls over 20,000 random
points, best of 300, at load 5 to 20: `scaleSpeed` 0.65 to 0.58 ms, a crossing `sweep` 1.03 to 0.64 ms
(1 step in 7 crosses a cell: 0.15 to 0.09 ms per tick), `allowDeposit` unchanged 0.29 ms.

The owner accepted the miss on 2026-12-12 and the remaining cost goes to the M3-SPEED WASM step. The
branch merged as a no-hash-change cleanup (it saves the drown-hook calls and the sweep DDA, and lets the
lattice be tuned).

---

## Addendum 2026-12-12: R3D as built (frontend-dev, lane `r3d`)

`Renderer3D` exists and implements `ViewRenderer`. 2D stays the default and nothing in
`packages/app/src/main.ts`, `packages/ui` or `packages/protocol` changed, so the 3D chunk is still
only reachable from the dev and e2e page (`view3d-spike.html`); the toggle, the preset setting, the
fallback toasts and the i18n keys are UI-3D's.

### 1. What exists (`packages/render3d/src`)

- `renderer3d.ts`: `Renderer3D` (`new Renderer3D(parent, options)` or `Renderer3D.create`, which
  probes WebGL2 and throws without it), `hasWebGL2`, `Renderer3DInfo` (numbers for the HUD and the
  tests). Beyond `ViewRenderer` it has the 2D `Renderer`'s extra methods that `main.ts` uses
  (`setOverlayTypes`, `setOverlayColony`, `setWar`, `setWarNests`, `setNestStores`,
  `setBlueprintPreview`, `setCellMarker`, `setSiteMarker`, `setCursorRing`, the stroke-preview acks,
  `screenToCell`, `cellOfNestPoint`, `soilSection`, `cellToScreen`, `soilCellAt`,
  `blueprintStats`, `roomAtCell`, `isFitted`, `canvasRect`, `info`), and the 3D ones: `rotateBy`,
  `tiltBy`, `orbitByPx`, `adoptCamera(cam2d, yaw, pitch)` (the toggle: centre and zoom carry, pitch
  89 degrees), `setQuality`, `setNestAxis`, `worldToScreen`, `rayAt`, `setOrbit`.
- Pure and unit-tested: `camera3d.ts` (orbit limits, pan, orbit, rotate, tilt, zoom about the
  cursor's ground point, 2D to 3D mapping), `footprint.ts`, `picking.ts` (height-field march and
  slice plane), `lod.ts` (presets, ant band, tile level), `tiles.ts` (cull and level per chunk),
  `tile-geometry.ts`, `ant-pack.ts`, `terrain-planes.ts`, `props.ts`, `overlay.ts`, `slice.ts`,
  `ant-geometry.ts`. Three.js layers: `terrain-layer.ts`, `ant-layer.ts`, `nest-layer.ts`,
  `decor-layer.ts`, `prop-geometry.ts`, `shaders.ts`. `controls3d.ts` is `attachControls3D`, the DOM
  binding (the 2D `attachControls` takes a `Renderer`, so UI-3D picks one per view).
- `packages/render/src/gestures.ts`: `Gestures.threeD` (default false) makes a two-finger pinch
  also emit `{ kind: 'rotate', radians }` and `{ kind: 'tilt', dy }`. Tilt locks once the fingers
  have moved 10 px together vertically with little twist or spread; after it, only `tilt` is
  emitted. The 2D renderer never sets the flag, so its actions are unchanged.

### 2. Decisions where the ADR left room

- **Orientation.** The scene mirrors y (`sceneY = -y`) at the shader and matrix boundary, and yaw 0
  looks toward -y, so the camera at pitch 89 degrees is the 2D camera and the world is not
  mirrored. `fromCamera2D` and `toCamera2D` are exact inverses (a test); `Renderer3D.camera` returns
  the 2D `CameraState` (target and px per cm at the target), so `main.ts`'s listener and zoom
  readouts keep working. The zoom limit "whole world in view" is the 2D minimum zoom.
- **Insets** (`setViewInsets`) use `PerspectiveCamera.setViewOffset`, so the canvas is the full
  area and the camera view is the free rectangle, as in 2D.
- **Focus.** `visibleRect` is the ground footprint, clipped to the 12-chunk square
  (`FOCUS_MAX_CHUNKS` = 12, 1,536 cm) around the target and to the world. `main.ts` needs no change
  to send `focus` from it.
- **Terrain data.** `TerrainStore` is reused for the merge of parts, the object list, the held
  early `water` message and `info`. The renderer copies the height and feature planes into its own
  `TerrainPlanes` (the store keeps its mirror private) and recomputes `groundHq` (15 lines, the
  sim's formula) because the store's copy is private as well; exposing both from `TerrainStore`
  would remove the copy and is a one-line change for whoever next owns that file.
- **Look.** One half-float height texture (cm above the lowest cell) and one `R8` feature texture;
  the feature colour comes from `TERRAIN_COLORS` through a 19-entry palette uniform, with a per-cell
  brightness variant from a hash and a hillshade from the height neighbours in the shader. So a
  theme switch is a uniform change, and `terrain-colors.ts` stays the single colour source (ART
  refines it). The 2D chunk RGBA bake is not used.
- **Water** follows the P3 correction: one instanced quad per wet environment cell, flat at
  `groundHq + waterHq` (`buildWaterInstances`), and the fragment shader discards where the fine
  height map is above the level, so shorelines follow the terrain. Tint and alpha use the 2D values.
- **Overlay.** One world `RGBA8` texture (terrain grid), updated per chunk through three's texture
  update ranges. Types are composited per chunk with the 2D `fieldBytesToRgba` mapping and alpha,
  and the CPU copy stays in sync, so a context restore re-uploads it whole.
- **Ants.** One instance buffer of 16 bytes per ant (`x, y, heading, style`, style =
  `colony + 16 carrying + 32 spriteClass`) rather than four normalised `Uint8` attributes; the
  vertex shader reads z and the slope from the height texture. Bands follow the 2D zoom thresholds
  (`lodBand`) on the px per cm at the target: close is the 118-triangle mesh (with a carried crumb
  that only shows on a carrying ant), mid is a slope-aligned two-triangle quad (not camera-facing),
  far is the `DensityGrid` heat drawn in the terrain shader (up to 3,000 ants stay billboards, as in
  2D). `low` has billboards only, `medium` the mesh when close, `high` the mesh when close or mid.
  An ant never draws shorter than about 3 px. The far heat is rebuilt only when a new snapshot
  arrived.
- **Presets.** `defaultPreset(coarsePointer)` is `low` on a coarse pointer and `medium` otherwise;
  `setQuality` changes it live (pixel ratio cap, prop density, tile detail distances). Props are
  thinned deterministically with a golden-ratio sequence.
- **The nest slice** is a vertical quad under the entrance of the nest, along the section axis,
  textured from `SoilStore` (rows from 0 to the depth; the 32 headroom rows are not drawn).
  The wire carries no section axis yet (ADR-006 section 2), so the axis is east and
  `setNestAxis(layer, bam)` lets the page say otherwise. `setViewLayer(layer >= 2)` selects the
  nest: the terrain on the camera's side of the plane is discarded in the shader (props and water
  too) and the camera eases (450 ms, instant with reduced motion) to face the slice; leaving
  restores the surface camera. Ants of the layer are drawn on the plane in their own small draw;
  the other nests show as faint outlines. `screenToCell` and `screenToWorld` use the slice plane
  while a nest is selected.
- **Picking.** `screenToWorld` marches the ray over the CPU height copy in 2 cm steps with
  bisection (`marchHeightField`); a test projects the hit back to the pixel. Ants are then picked
  by the page with the existing 2D `hit-test.ts` around that point.
- **Context loss.** `webglcontextlost` is prevented and rendering pauses; `restored` resumes (three
  re-uploads from the CPU copies). `onFallback('context-lost')` fires after 3 s without a restore,
  and `onFallback('slow')` when the render CPU p95 is over 33 ms for 5 s on `low`; the page decides
  what to do (UI-3D shows the toast). Layers keep their GPU buffers for their lifetime (the
  decor layer first re-created its buffers for every `world` message, and in WebKit every such
  `delete` after a restore logged `INVALID_OPERATION`: now only growth replaces a buffer).
- **Test page.** `view3d-spike.html` now runs the real renderer over a real sim worker
  (`?scenario=`, `?ants=`, `?quality=`, `?theme=`, `?pitch=`, `?yaw=`, `?dist=`, `?at=nest`,
  `?slice=1`, `?tool=brush`, `?speed=`, `?paused=1`, `?webgl=off`). It routes the `terrain` and
  `water` messages that `SimClient` still drops straight to the renderer; UI-3D replaces that with
  a `SimClient` case. `e2e/view3d.spec.ts` is the section 8 suite (canvas fills seven viewports,
  camera mapping, picking round trip, mouse and keys, touch pinch, twist and tilt, brush stroke
  quantisation, footprint clip, presets, nest slice); `e2e/view3d-spike.spec.ts` keeps the CSP,
  context loss and fallback checks and prints the numbers below.
- Edits outside `packages/render3d` and `gestures.ts`, none of them behavioural:
  `packages/render/package.json` gains subpath exports (`camera`, `gestures`, `terrain-store`,
  `terrain-colors`, ... ) so that `render3d` never imports the package root, which pulls PixiJS;
  `packages/app/src/view3d-spike.ts` and the two e2e specs above.

### 3. Numbers (this host, software GL, 960 x 600, pixel ratio 1; render CPU ms per frame, not fps)

Load average 8 to 12 from other lanes while measuring. CPU is `Renderer3D.render`: snapshot
interpolation, packing, scene submission. Sim: `stub:20000` (20,000 random-walk ants over the 600 cm
stub terrain) unless noted.

| View | Chromium p50 / p95 | WebKit p50 / p95 | ants drawn | draw calls | triangles |
| --- | --- | --- | --- | --- | --- |
| whole world, medium (far band: density heat of 20,000) | 6.1 / 13.1 | 9.7 / 17.7 | heat | 7 | 22.7 k |
| whole world, low | 6.6 / 17.4 | 10.7 / 21.5 | heat | 8 | 21.9 k |
| zoom 1.9 px/cm, medium (billboards) | 2.9 / 6.2 | 14.4 / 24.5 | 4,064 | 8 | 54.6 k |
| zoom 1.9 px/cm, high (mesh) | 3.2 / 13.9 | 140 / 214 | 4,057 | 10 | 596 k |
| close (80 cm), high (mesh) | 2.5 / 5.1 | 18.3 / 31.9 | 602 | 9 | 124 k |
| real sim `bench-20k-terrain`, 20,000 ants, medium, default view | 1.2 / 3.0 | 15.6 / 33.4 | 2,177 / 1,733 | 8 | 49 k |

- Chromium runs the GPU work in its GPU process, so its figures are the CPU side of the 8 ms
  budget: met in every row (the far band's 6 ms is the 20,000-ant interpolation, count and the 256 x
  256 heat upload, done at snapshot rate). WebKit's software GL rasterises inside the render call,
  so its figures measure the rasteriser (596 k triangles: 140 ms), as in the R3D-S addendum; the
  budget has to be re-read on a real GPU. The 2 week software-GL report that section 7 asks for
  starts from these rows; no ratio against 2D was gated here.
- Draw calls 6 to 10 (budget 150); triangles at most 0.6 M (budget 1.5 M).
- Memory: 3 textures and 12 geometries; JS heap 9.5 MB (Chromium). GPU memory by arithmetic for
  the 600 cm world: height 0.18 MB, feature 0.09, overlay 0.36, density 0.26, ants 0.32 (20,000 x 16
  B), about 1.3 MB; at 30 m (1,500 x 1,500 cells) the three world textures are 2.3 + 4.5 + 9 = 16
  MB plus the ant buffer, well under 150 MB. Not measured on a device.
- Bundle: the lazy 3D chunk (three, tree-shaken, plus this package and the pure `render` helpers) is
  611,790 B raw, **153,773 B gzip -9** (limit 250 KB). The production main entry grew from 721,815
  to 722,362 B raw (223,513 to 223,740 B gzip -9): +227 B gzip, from the two gesture actions
  (limit 5 KB). `bundle.test.ts` still shows no three and no spike page in the production build.
  No `eval` or `new Function` in the chunk; no CSP change.
- Browsers: Chromium and WebKit pass the suite here, with no CSP violation (WebKit's known inline
  stylesheet from `page.screenshot` excepted) and no console error. Firefox has no WebGL on this
  host: the page falls back to 2D; CI's Firefox runs the suite.
- Screenshots: `/home/claude/share/formicarium-m0/ter-3d/` (the four biomes in both themes in
  Chromium and WebKit, the nest slice, the ant mesh close up).

### 4. Not done, left for UI-3D and ART

- The `high` preset's directional shadow map: the `shadow` flag is in the table but nothing draws
  it. Lighting is a sun direction and an ambient level per theme (`look.ts`).
- Drawn in 2D but not yet in 3D: canvas text (`setLabels` only stores the strings), the blueprint
  rectangle preview and the inspected-cell marker (stored, readable through `blueprintPreview` and
  `cellMarker`), the climate overlay of rooms, war nest rings and colony names, the store gauges.
  The tools still work: `screenToCell` gives the cell and the page can draw its own overlay.
- Props are plain shapes (icosphere, cylinders, crossed cards, box); decals, litter noise and the
  wall door gaps are ART's. Biome palettes are the first-pass ones of `terrain-colors.ts`.
- The page-level pieces of section 4.1: lazy `import()` from `main.ts`, the 60 s keep-alive after
  switching back, the remembered choice, the unavailable-toggle state on Firefox, `?webgl=0` with
  the toast, and the buttons for rotate and tilt (the actions and methods exist).

## Addendum 2026-12-12: UI-3D as built (frontend-dev, lane `ui-3d`)

The page has the 2D/3D toggle, the quality setting, the rotate and tilt buttons, the fallback
toasts, the four environments in the World dialog and the en and sk keys. `SimClient` routes
`terrain` and `water`, so the `env-*` worlds show their terrain in 2D, which stays the default.

### 1. What exists

- **`packages/app/src/client/view-host.ts`: `ViewHost`.** One object that stands for "the renderer"
  in `main.ts`, `tutorial-glue.ts` and the e2e hooks (`__formicarium.renderer` and `.view`). It
  holds the 2D `Renderer` and, after first use, the `Renderer3D`, and forwards every `ViewRenderer`
  call and the extra ones `main.ts` uses to the active one. What the worker and the page told the
  view (world, terrain parts of the newest send, water, theme, climate, overlay types and colony,
  war, nest stores, markers, blueprint preview, layer, insets, view listener) is remembered and
  replayed into the renderer that takes over, so a switch needs no worker message. Two things are
  not replayed: pheromone fields (the worker's 2 s full cycle refills them) and the nest soil (the
  page subscribes again, `soilNest = -1`).
- **Lazy 3D.** `load3d: () => import('@formicarium/render3d')` in `main.ts`; `bundle.test.ts` now
  asserts the three.js chunk exists, is not the entry, is not preloaded by `index.html`, has no
  `eval` or `new Function` and is under 250 KB gzip (it replaces the old "no three in the build"
  check). The host imports only types from `render3d`.
- **Switch.** To 3D: the Pixi canvas is hidden (`display: none`; its ticker was already stopped,
  the page drives `render`), the 3D canvas is created in `#view`, the state is replayed, one frame is
  drawn so the renderer takes its insets, then `adoptCamera(2D camera)` (centre and zoom carry, pitch
  89 degrees, yaw 0). Back to 2D: `setZoom` then `lookAt(target)`, 3D canvas hidden, the instance kept
  for 60 s (`KEEP_ALIVE_MS`), then `dispose()`. A flip inside the 60 s reuses the instance. In a nest
  view (layer 2 or more) the layer carries and the camera does not (each view eases to its slice).
  `main.ts` rebuilds its controls on every switch (`attachControls` or `attachControls3D`, the
  inspect press listeners and the Escape handler, all on an `AbortController`), re-asks for the nest
  soil, re-syncs insets and the canvas help text, and refocuses the canvas when focus fell to `body`.
- **Fallbacks, all to 2D with a toast** (`view3d.toast.*`, shown through the saves toast area):
  `unavailable` (no WebGL2, probed on first use), `forced` (`?webgl=0`, the chunk is never
  fetched, the toggle shows `data-state="unavailable"` and the quality setting hides), `failed`
  (chunk or context creation threw), `contextLost` and `slow` (the `onFallback` callbacks of
  `Renderer3D`). Every reason but `forced` also resets the remembered choice to 2D.
- **Remembered choice.** `localStorage` `formicarium.view.v1` (`2d` or `3d`, written only for the
  player's own pick) and `formicarium.quality.v1`. `?view=3d|2d` overrides the stored view; the
  tutorial starts in 2D whatever is stored (its spotlights are laid out for the flat view).
- **Quality.** `low`, `medium`, `high` in the menu (`#menu-quality-*`, a segmented group like the
  interface size). Default `low` on a coarse pointer and `medium` otherwise, raisable on a phone;
  applied at once with `Renderer3D.setQuality`.
- **Camera buttons.** `#btn-rotate-left/right` (15 degrees each) and `#btn-tilt-up/down` (8 degrees,
  inside the 15 to 89 limits), shown in 3D only, in the view bar and in the phone zoom stack, at
  least 44 px, with `aria-label`s; keys Q E R F (listed in the help dialog) do the same. The
  buttons call `ViewHost.rotateStep` and `tiltStep`.
- **Worlds.** `ENV_SCENARIO_TABLE` (`scenario-table.ts`) and `biome-table.ts` (scenario to biome id,
  drift-tested against the data and `BIOME_IDS` in the worker folder). `env-garden`, `env-forest`,
  `env-steppe` and `env-urban` are accepted in `?scenario=` and offered in the World dialog with
  an "Environment" tag and the biome name (`biome.<id>.name`); the bench and golden rows are not
  offered. `surface.<kind>` keys and `SURFACE_KEYS` (kind id to key) exist for the ground inspect
  of a later lane; nothing shows them yet (the main thread has no height or feature plane: see
  section 3).
- **Tests.** Unit: `view-host.test.ts` (12), `sim-client.test.ts` (terrain and water routing),
  `scenario-table.test.ts` and `biome-table.test.ts`, `view3d-settings.test.ts`,
  `view3d-controls.test.ts`, `surface-names.test.ts`, `world-choices.test.ts`, `bundle.test.ts`.
  e2e: `e2e/ui3d.spec.ts` (Chromium and WebKit; Firefox runs everything that does not need WebGL
  and skips the 3D cases once the toggle refuses).

### 2. Decisions where the ADR left room

- **ViewHost, not a renderer swap inside `main.ts`.** `main.ts` is 1,600 lines and names its renderer
  in about 100 places. One delegating object kept that diff small and gave the replay a home.
- **One zoom surprise.** `Renderer3D.adoptCamera` turns the 2D zoom into a distance with the free
  height it knows at that moment; the insets only apply at the next frame, so the first attempt
  came out 22 percent off. The host draws one frame (`render(null, now)`) before `adoptCamera`. A
  later change of the free height (a panel opening) still changes the 3D zoom, as the R3D addendum
  describes; the 2D renderer keeps its zoom in that case.
- **Toast area.** The fallback messages use the saves toast (`savesToast`), which is mounted in every
  mode except replay.
- **No new button for "3D" in the menu.** The toggle is in the view controls only; the menu has the
  quality setting.

### 3. Not done

- Inspect of the ground (`surface.<kind>`): needs the height and feature mirror of `TerrainStore`
  (render lane; one-line export, see the R3D addendum). Not touched.
- The blueprint rectangle, the cell marker, canvas text and the war rings in 3D (R3D "not done").
- Visual tests per biome (E-ENV).

### 4. Numbers

- Main entry (production build, `index-*.js`): 722,362 B raw, 223,741 B gzip -9 on main
  (`c0caff5`) and 742,460 B, 229,996 B with this lane: **+20,098 B raw, +6,255 B gzip**. That is over
  the 5 KB of the spike gate (§6.1 item 2, which measured the gesture change alone). Most of it is
  the two catalogs (about 70 keys each, always loaded), the host and the controls. The lazy 3D
  chunk is unchanged: 611,744 B raw, 153,757 B gzip -9 (limit 250 KB).
- Slovak strings that need a review carry `TODO(sk-review)` in `sk.ts`: the biome names (Záhrada,
  Lesná pôda, Step, Nádvorie), `surface.dry_crust`, `surface.log`, `view3d.tiltUp`, `help.key.tilt`
  and the terms pohľad (view) and nakláňať (tilt), added to the glossary.

## Addendum 2026-12-12: E-ENV exit evidence (developer, lane `e-env`)

Checked on main `c2e6cac` plus this lane. Where this addendum and §10 differ, this addendum wins.

### 1. What was built

| Piece | Where |
| --- | --- |
| `env-garden` golden: scenario `env-golden` (already in `scenarios-env.json`, so no data row was added), seed 7, 9,600 ticks, capacity 2,048, no initial ants (one founding queen). Script `env-garden.script.json`: focus, two strokes over the pond (x 468 to 548 cm, y 469 cm) and over the paving (x 2 to 40 cm, y 375 cm) before the rain, speed 3x, pause and resume, then two strokes over the same pond and paving **during** the rain (ticks 7,400 and 7,800 of the rain's 7,200 to 8,640), focus. | `packages/tools/fixtures/golden/env-garden.{flg,flg.json,script.json}`; `pnpm golden:update:env`, chained into `pnpm golden:update` |
| Node leg | `packages/tools/src/env-golden.test.ts`: replay from the header with every checkpoint, byte-for-byte rerun of the script, the run spans the rain with strokes before and during it, and the strokes are in the hash |
| Browser leg | `e2e/env-golden.spec.ts` (`@golden`): the log is served by the test, the hash is read from the sidecar; Chromium, WebKit and Firefox |
| Visual and rain pass | `e2e/env-visual.spec.ts` (section 4) |
| Report-only emergence | `fm emergence-env`, `pnpm test:emergence:env`, `packages/tools/src/emergence-env.ts` (section 3) |
| CI | `.github/workflows/ci.yml` (section 2) |
| Zero allocation | `zero-alloc.test.ts`: the rain probe now runs `env-forest`, `env-steppe` and `env-urban` as well as `env-garden` and `bench-20k-terrain`; no bound changed (median under 300 B, p90 under 3,000 B per tick) and all five pass |

**The `env-garden` final hash is `66689978bc35b7d6`** (97 checkpoints, data hash of `env-golden`).
`pnpm golden:update` was run once and added only the three `env-garden.*` files: `git status` showed
no other golden file touched, so the four legacy hashes are unchanged (trail-toy `cfcf824cd9eee1f0`,
war-duel `e7cb84d54d7172a1`, m1-colony seed 3 `f04fd50efbf24d3e`, the m2-nest save). The browser run
printed the same hash in all three browsers: `env golden replay chromium|firefox|webkit:
{"ok":true,"checkpointsChecked":97,"endTick":9600,"finalHash":"66689978bc35b7d6"}` (about 0.4 s of
worker time each). Firefox has no WebGL here, but the golden runs in the worker, so it needs none.

### 2. CI

- `Golden replay (Node)` also runs `fm replay .../env-garden.flg` and `env-golden.test.ts`; the three
  `Golden replay (browser)` jobs pick the new spec up through `--grep @golden`.
- The `Benchmark` job has a new step `Terrain cost, paired`: `fm bench-pair bench-20k-terrain
  bench-20k-terrain --baseline-no-terrain --rounds 3`, written to the step summary. It fails only when
  the median total delta is over **3.0 ms**. Proposed bound and why: the owner accepted +1.11 ms
  (target +1.0), the idle-host runs scatter by about 0.3 ms, and a shared runner's pair showed single
  rounds of +6 and +23 ms on this busy host; the median of three damps that, and three times the
  accepted miss is far from a real regression (a doubled terrain cost would be +2 to +3 ms). Job
  timeout 15 to 30 minutes for the extra three rounds. The bound is a proposal for the owner to move.
- `Emergence`: `pnpm test:emergence:env` after the gate, report only (always exits 0).
- The 3D and visual e2e suites (`view3d`, `ui3d`, `env-visual`) already run in the three-browser
  `e2e` matrix job, which has no `continue-on-error`: they gate in all three browsers on CI, as §10
  says. "Chromium gated, WebKit reported" from the lane brief is **not** how the matrix is set up;
  `env-visual.spec.ts` follows it inside the spec instead: the pixel checks (not blank, biomes differ,
  light brighter than dark) assert in Chromium only and are annotated and logged in WebKit and
  Firefox, while the state checks (wet cells rise in the storm, workers out, no console or CSP error)
  assert everywhere. Flip the matrix instead if WebKit should only be reported.

### 3. Report-only emergence on garden terrain

`fm emergence-env [--seeds N] [--warmup N] [--measure N] [--workers N]`. The terrain only exists for
living scenarios, so the legacy two-source layouts cannot take a biome. The variant is
`bench-20k-terrain` cut to 600 workers without brood, with two equal sugar piles at 80 cm (near) and
160 cm (far) from the entrance line, placed over two of the four nest entrances. After 3,000 ticks of
warm-up it counts the stock taken from each pile in the next 3,000, once on the garden terrain and
once on the same world with the terrain systems off (`noTerrain`, the flat control). Seeds 1 to 10:

| | pooled near share | mean | near pile wins |
| --- | --- | --- | --- |
| garden terrain | 43 % | 44 % | 5 of 10 |
| flat control | 47 % | 48 % | 4 of 10 |

So the terrain moves the share by -4 points, inside the seed scatter (the per-seed shares run from 2 %
to 97 % in both rows). The finding is not about terrain: the living colony does **not** concentrate on
the nearer pile in this layout even on flat ground (the legacy toy ants reach 95 %). The living
colony's foraging has no shortest-path trail effect at this size and warm-up that this test can see.
Reported, not gated, as §8 says. It should be read with the caveat that the nest's four entrances sit
along one line, so "near" is only near the second entrance; a cleaner layout (one entrance) needs a
scenario row, which this lane did not add. Open for the owner and the game designer.

### 4. Browser pass (`e2e/env-visual.spec.ts`, screenshots in `/home/claude/share/formicarium-m0/e-env/`)

Run in Chromium, WebKit and Firefox under the host lock: **52 passed, 2 skipped** (the two Firefox 3D
cases, no WebGL), no console or CSP error. Seed 3, paused, whole 600 cm world framed.

- **Four environments, both themes, 2D and 3D** (`<browser>-<biome>-<theme>-<2d|3d>.png`). Mean-colour
  distance between every pair of biomes (RGB, 0 to 441), Chromium: 2D dark 8.8 to 27.3, 2D light 13.4
  to 28.2, 3D dark 6.3 to 31.4, 3D light 10.9 to 14.6; the gate is more than 6. The closest pair is
  garden and forest floor in the dark theme. WebKit's numbers match to the decimal. The dark theme
  has a mean luma under 110 and the light theme over 110 in all four views.
- **Rain, from saves the tools write** (`fm save` mid-way through each biome's heaviest default storm,
  `<biome>-<theme>-rain-<2d|3d>.png`, loaded in the page and paused). Wet 16 cm cells at tick 0 and
  in the storm: garden 48 and 391 (tick 94,896, 63 ants), forest floor 0 and 277 (tick 94,896),
  steppe 0 and 3,192 (tick 120,816, 5 ants), urban 0 and 1,294 (tick 120,096, 72 ants); the garden
  pond is the 48. The sim-side evidence that ants avoid or wade is the sweep, wading and drowning
  tests of S-TER; the pass shows that the puddles exist and are drawn in the browser, and that the
  workers are out in the same view. **The puddles are subtle on screen** (a tint over the ground in
  2D, a darker, glossy patch in 3D); the owner may want a stronger water look from ART.
- **Forest floor.** The founding colony of the forest floor has died out before the day-13 storm on
  every seed tried (1 to 8): 13 ants at tick 20,000, 6 at 50,000, none at 90,000. Its storm shot
  shows the puddles and the end-of-colony dialog (`forest_floor-<theme>-rain-dialog.png`), and a second
  save at tick 20,000 shows its workers (`forest_floor-<theme>-workers-*.png`). This is a balance
  finding for the game designer (food or climate of the forest floor, ADR-009), not an E-ENV change.
- **Phone (390 x 844) and tablet (820 x 1180) emulation, both themes**, garden in 2D and 3D
  (`device-<phone|tablet>-<theme>-<2d|3d>.png`): the 3D canvas fills the viewport width, no console
  error. The existing `ui3d.spec.ts` covers the breakpoint bands and the 44 px buttons.
- This was a scripted browser pass by the developer, not a separate `tester-ui` agent run; a
  `tester-ui` review of the screenshots is still advised before the owner's look at the four worlds.

### 5. §10 exit gate, item by item

| §10 item | Result | Evidence |
| --- | --- | --- |
| Four environments run in the browser in 2D and 3D, visibly distinct terrain, rain makes puddles ants avoid or wade | **Met**, with the forest-floor colony note | section 4; sim half in S-TER (`sweep`, `wading`, `drowning` tests) |
| `bench-20k-terrain` within budget (ruling: same world off and on, Code at most +0.5, Behaviour at most +0.5, Total at most +1.0 ms) | **Missed, accepted by the owner on 2026-12-12**; not fixed here | `fm bench-pair bench-20k-terrain bench-20k-terrain --baseline-no-terrain --rounds 5` on this host with the lock held and other lanes' processes around (load 2.0 before, 1.3 after): rounds +23.27, +1.47, +0.44, +6.14, +1.00 ms; **median +1.47 ms** (16.20 off, 17.67 on); phases: movement +0.80, decision +0.58, fields +0.06, physiology +0.03, interactions +0.02, so Code about +0.83 and Behaviour about +0.60. Rounds 1 and 4 are noise from the busy host. The ster-perf idle-host measurement of record is Code +0.67, Behaviour +0.39, Total +1.11 ms; this run is above it because the host was busy and is consistent with it within the scatter. The remaining cost goes to the M3-SPEED WASM step. CI reports the delta and fails over 3.0 ms (section 2) |
| `env-garden` golden replays identically in Node and three browsers; four legacy hashes unchanged | **Met** | section 1; `pnpm check` green: 242 test files, 2,623 tests (1,650 s at load 9 to 14, no timeout); `legacy-hashes.test.ts`, `golden.test.ts`, `war-golden.test.ts`, `golden-save.test.ts` among them |
| Save, load and continue gives the same hash on `env-garden` during rain (ADR-007 §7) | **Met** (existing test, rerun) | `save-continue.test.ts`: `env-golden with saves before, during and after the rain` |
| 3D e2e and visual suites green in Chromium and WebKit here; all three on CI | **Met here** (full e2e, Chromium and WebKit, built with `build:e2e`, under the lock: 791 passed, 23 skipped, 0 failed in 44 minutes at load 9 to 13); CI runs all three, Firefox's 3D cases skip on this host and run the fallback test on CI | `view3d.spec.ts`, `ui3d.spec.ts`, `env-visual.spec.ts`. **Firefox without WebGL on CI**: GitHub's Firefox may have software WebGL; the specs skip the 3D cases when the browser has none, and the Firefox golden does not need it |
| 3D chunk at most 250 KB gzip and lazy | **Met** | production build: `src-*.js` 617,482 B raw, **156,187 B gzip -9**; "nothing of the 3D view has loaded in 2D" asserted in `ui3d.spec.ts` |
| tester-ui pass, desktop, tablet and phone, both themes | **Partly**: scripted pass done (section 4), no `tester-ui` agent run | `device-*` and `*-<theme>-*` screenshots |

### 6. Deviations and items for the owner

1. **Terrain speed budget: accepted miss** (Code +0.67, Total +1.11 ms idle; +1.47 ms median on the busy
   host today). Nothing was tuned in this lane.
2. **Main bundle +6 KB gzip over the old 5 KB spike gate, pending owner.** Production entry
   `index-*.js` is now 745,080 B raw, **231,286 B gzip -9**, +7,545 B over main `c0caff5` (223,741 B);
   UI-3D recorded +6,255 B, and the rest came in with ART and the later lanes. The lazy 3D chunk is
   156,187 B against the 250 KB limit. The 5 KB figure measured the gesture change alone (§6.1 item 2);
   the owner has not yet accepted the larger number.
3. **R3D's "not done" list is still open** (R3D addendum §4): the `high` preset's shadow map; canvas
   text, the blueprint rectangle preview, the inspected-cell marker, the climate overlay of rooms, war
   rings and the store gauges in 3D; ground inspect (`surface.<kind>`). The 3D e2e covers what exists.
   UI-3D's list (section 3 there) and its `TODO(sk-review)` Slovak strings are also open.
4. **Firefox has no WebGL on this host.** On CI, 3D cases run when the Firefox build has WebGL and skip
   with a reason otherwise; the owner may want the CI Firefox result checked once by hand.
5. **Zero-alloc probe widened, not loosened** (all four environments now). **The CI terrain bound of
   3.0 ms** and **the matrix gating of WebKit** (section 2) are proposals.
6. **Forest-floor colony dies before the first heavy storm** and **the living colony shows no
   shortest-path concentration on a flat or garden world** (section 3): both are for the game designer.
7. Ownership: this lane also touched `package.json` (the `golden:update:env` and
   `test:emergence:env` scripts), `packages/tools/src/{cli,emergence-env}.ts` and
   `packages/tools/src/zero-alloc.test.ts`, which the brief did not list, because the emergence
   variant and the probe rows live there. No data, sim, render, ui or protocol file changed.

### 7. Owner sign-off and CI numbers (added 2026-12-12)

- **Owner review of the ART contact sheet** (`/home/claude/share/formicarium-m0/art/contact-sheet.png`,
  2026-12-12): "I like 3D light and dark". **The 3D look in both themes is signed off by the owner**,
  with the dark theme kept as it is: the 3:1 contrast rule is not relaxed. The 2D views were shown
  but not commented on: recorded as shown, no objection. This closes the "screenshots signed off by the
  owner" condition of the ART row in §9 for the 3D look.
- **CI paired terrain bench** on the first run of the new step (GitHub runner, 3 ABBA rounds): +0.65,
  +0.88, +0.81 ms, **median +0.81 ms** (9.68 ms off, 10.50 ms on), inside the bound of 3.0 and also
  inside the original +1.0 ms total target. The accepted miss of section 5 was measured on this host,
  which is slower than the runner.
- The CI emergence-env report is identical to the local one (43 % against 47 %), as it must be: the
  run is deterministic.

## Addendum 2026-12-12: R3D-POLISH as built (frontend-dev, lane `r3d-polish`)

Three small tasks on the 3D view and the ground inspect. No change to `sim`, `data`, the protocol or
the golden hash.

### 1. As built

- **Food piles in 3D** (`decor-layer.ts`, `pile-geometry.ts`). Sugar is a low dome (height 0.5 of
  its radius), prey a low four-sided pyramid whose footprint is the same rotated square as the 2D
  marker (corners `1.15 r` along the axes, height 0.62 r). The P2 rim is part of the geometry: a
  light band round the base in `foodEdge` or `preyEdge`, the body in `food` or `prey` shaded by
  height (dome) or by face (pyramid), and a short skirt below the base so a pile on a slope does not
  float. The colours are vertex colours of one `BufferGeometry` per kind, so each kind is **one
  instanced mesh and one draw call** (the old disc was one call for both kinds; the piles now cost
  two). `applyTheme` rewrites the colour attributes in place. The old geometry was a disc of the
  pile's radius times `0.35 + 0.65 fill`; the radius is now the 2D rule: the real footprint
  (`radiusPu / PU_PER_CM`) times the square root of the stock share, never under 3 px, so a pile
  has the same size in world units in both views. Spent piles (`amount <= 0`) and piles of another
  layer are not drawn, as in 2D. A pile sits on the highest of five ground samples under its
  footprint.
- **Ground inspect** (`TerrainStore`, `inspect-store.ts`, `inspect-format.ts`, `main.ts`).
  `TerrainStore.planes` is a read-only view (no copy) of the merged height and feature planes and
  of the derived `groundHq`, null until a send is complete; `surfaceAt(xCm, yCm)` gives the cell,
  its surface kind and the water depth over it. `TerrainPlanes` of render3d now wraps these arrays
  (`TerrainPlanes.over`), so the duplicate copy and the second `groundHq` computation that R3D
  recorded are gone; flat worlds still own zeroed arrays. `ViewRenderer.surfaceAt` is on both
  renderers and `ViewHost`. A pick that hits no entity, pile, zone or nest cell now falls through
  to a new target `{ kind: 'ground', tx, ty, feature, depthHq }`; the card (`data-kind="ground"`)
  has the title "Ground", a row "Surface" with the `surface.<kind>` name (`#inspect-surface`,
  `data-value` the kind id) and, when wet, "Water depth" in cm (`#inspect-water`, `data-value`
  in hq, 1 hq = 0.025 cm). Locate centres on the cell. Worlds without terrain (the stubs, the M0
  scenarios) have no `surfaceAt`, so a click on empty ground still closes the card. A pick is now
  also resolved before the first snapshot frame (a world waiting for its founding site): the entity
  step is skipped when there is no frame.
- **3D markers on the nest slice** (`slice-marks.ts`, `DecorLayer.setSliceMarks`). The blueprint
  rectangle (a translucent fill, a wide black outline and a thin outline in the kind colour of 2D)
  and the inspected cell (black and white outline) are drawn in the plane of the slice from the
  stored `blueprintPreview` and `cellMarker`. Both are instanced unit planes that ignore the depth
  test, so they stay visible over ants and soil: two draw calls while a blueprint is shown, one
  for the cell outline alone, none otherwise. Line widths are in px (`1 / pxPerCm` cm).
- **Tests.** Unit: `terrain-store.test.ts` (planes, `surfaceAt`), `terrain-planes.test.ts` (shares
  the store arrays), `pile-geometry.test.ts` (dome bounds, diamond footprint, recolour in place,
  radius rule), `decor-layer.test.ts` (one mesh per kind, spent and underground piles skipped,
  sizes, palette, marks, heap-counter test that `setSliceMarks` allocates nothing per frame),
  `slice-marks.test.ts`, `inspect-format.test.ts` (`groundView`), `inspect-store.test.ts`. e2e:
  `e2e/r3d-polish.spec.ts` (ground inspect in 2D and 3D on dry and wet ground, pile shapes and
  footprint in 3D by pixel measurement, blueprint and cell marks on the slice).

### 2. Not done, still open

- Canvas text in 3D (`setLabels` only stores the strings), the war nest rings and colony names, the
  climate overlay of rooms and the store gauges in 3D.
- The `high` preset's shadow map (unchanged).
- The ground card shows the surface and the water only; it has no height or slope row.

### 3. Numbers

- Render cost (garden, `low`, Chromium software GL, 6 piles of both kinds, load average 7, two
  alternating runs each, before = `c2e6cac`): draw calls 7 to 8 close up and 6 to 7 wide (the piles
  went from one mesh to two); triangles 53,326 to 53,974 close and 16,590 to 17,238 wide
  (+648 for the six piles); geometries 12 to 14. CPU ms per frame
  (median) 0.75 and 0.84 before, 0.98 and 0.96 after close up; 0.62 and 0.67 before, 0.73 and 0.72
  after wide, about +0.1 to +0.2 ms. The rasteriser's time is not in these numbers (software GL).
- Bundle (production build): the main entry grew from 745,080 to 746,920 B raw (231,286 to 231,858 B
  gzip -9, +572 B: the ground card, its keys and the target); the lazy 3D chunk from 617,482 to
  621,549 B raw (156,187 to 157,521 B gzip -9, +1,334 B; limit 250 KB). The worker is unchanged.
- Screenshots: `/home/claude/share/formicarium-m0/r3d-polish/` (garden piles close up in both
  themes, the ground card in 2D and 3D on dry and wet ground, the slice with a blueprint and a
  marked cell).

## Addendum 2026-12-12: 3D default by owner decision (frontend-dev, lane `view-default`)

The owner replaced "2D default, 3D opt-in" with "let the person choose in settings, 3D (default) or 2D".
This addendum supersedes the sentences of "UI-3D as built" that say 2D is the default, that
the remembered choice starts at 2D, and that a fallback resets the remembered choice.

- **Default.** With no remembered choice (and no `?view=`) the page starts in 3D on desktop and on
  phones (`DEFAULT_VIEW` in `view3d-settings.ts`; `savedView` returns it, the new `chosenView` returns the
  stored pick or null). The 2D canvas is up first and the 3D chunk (lazy, about 154 KB gzip) loads behind it, so the
  first paint is the flat view and the toggle shows its busy state while the chunk loads. Phones keep
  the `low` quality preset by default and can raise it.
- **Setting.** The menu has a "View" row (`#view-setting`, buttons `#menu-view-3d` and `#menu-view-2d`,
  keys `view3d.setting*`) next to the quality row. It calls the same `onView` handler as the quick toggle
  and reads `HudState.view`, so the two stay in sync; both write `formicarium.view.v1`. The row hides where
  3D is unavailable (like the quality row) and is disabled while the chunk loads.
- **Fallbacks** (no WebGL2, `?webgl=0`, failed start, context lost, slow) still return to 2D with the
  existing toast, with one change: **a fallback never writes `formicarium.view.v1`.** The key now holds
  only what the player picked, and a device problem is not a pick; overwriting it would turn a default
  or an explicit 3D into a silent 2D. A slow or context-lost fallback instead leaves
  a separate device note, `formicarium.view.fallback.v1` (`slow` or `context-lost`), so later visits
  start in 2D silently; an explicit 3D pick (menu or toggle) clears the note and tries 3D again, and
  `?view=3d` ignores the note (lead's ruling, same day). Second
  change: for a player with no stored choice and no `?view=`, the start-up attempt that fails for
  `unavailable` or `forced` is silent (a toast on every visit to a browser without WebGL would be
  noise; the toggle shows its unavailable state and the View row is hidden). An explicit choice
  (stored 3D, `?view=3d`, a click on the toggle) still gets the toast.
- **Tutorial.** Still starts in 2D whatever is stored and never writes the key. Leaving the tutorial
  goes through a page load of an ordinary world, which applies the stored or default view, so the
  player's view returns without extra code.
- **Tests.** Unit: `view3d-settings.test.ts` (default 3D, `chosenView`, unreadable storage).
  e2e: new `e2e/view-default.spec.ts`; `e2e/playwright.config.ts` now pins `formicarium.view.v1 = 2d` in the
  default storage state so the specs written for the flat view keep testing it, and `ui3d.spec.ts`
  asserts the pin and that a fallback leaves a saved 3D choice in place.
- **Main-entry size rule (owner decision 2026-12-12).** The owner accepted the growth of the main
  entry to about 231 KB gzip (+7.5 KB over c0caff5, above the old 5 KB spike gate). New rule: the
  main entry may grow by at most +5 KB gzip per lane from here, measured against the previous main;
  the baseline is the size after this lane. This lane's own growth: 231,286 to 231,428 bytes gzip,
  +142 bytes (the View row, one setting helper, two toast conditions).

## Addendum 2026-12-12: Slovak environment and 3D strings approved (architect, lane `adr-013`)

The `TODO(sk-review)` items that the UI-3D addendum (§4, "Slovak strings that need a review") and
the E-ENV exit evidence (item 3) list as open are closed for these terms. The owner approved them
on 2026-12-12 after a native review, and commit `56447eb` removed their markers in
`packages/ui/src/i18n/sk.ts` and recorded them in the glossary and in `docs/design/environments.md`
(no translation text changed):

- biome names "Záhrada", "Lesná pôda" (shipped in place of the proposal "Lesná hrabanka"), "Step"
  and "Nádvorie";
- surface names "Suchá kôra" (`surface.dry_crust`) and "Kmeň na zemi" (`surface.log`);
- the ground card "Terén" (`inspect.ground.title`, kept over "Zem"), "Povrch" and "Hĺbka vody"
  (`inspect.ground.water`);
- the tilt wording (`view3d.tiltUp`, `help.key.tilt`, "nakláňať") and "Pohľad" for the view setting.

Still open: "spraš" (loess, in `world.desc.env-steppe`, still marked in `sk.ts`), the biome blurbs
(not in the catalog yet) and "kopec" (the wood-ant mound term), as `docs/design/environments.md`
lists them.

## Addendum 2026-12-21: the biome `predators` block is filled (ADR-015)

ADR-015 §4.2 completes `BiomePredatorDef`:

- `animal` (required, an id in the new `predators.json`);
- `densityPerSquareMetreCount` (hunters);
- `eventsPerGameDay` (one area event per biome at most).

The biome `schemaVersion` stays 1 because the block was reserved and empty. `hashedDataFor` hashes
the block as `[]` unless the run's predators flag is on (ADR-015 §4.5), so every `env-*` data hash
and the `env-garden` golden are unchanged. Scenario rows gain the non-hashed
`predatorsDefaultFlag` (true on the four `env-*` worlds).
