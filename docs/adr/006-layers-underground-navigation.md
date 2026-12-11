# ADR-006: Layers, underground grid and navigation

- Status: Proposed (2026-11-29). Architect's working decisions for M2; points for the owner are
  in §17.
- Date: 2026-11-29
- Governs: M2.2–M2.8 and M2.10 of `docs/implementation-plan.md`, in `packages/sim`, `data`,
  `protocol`, `app`, `render`, `ui` and `tools`. ADR-007 covers saves (M2.9).
- Confirms plan decision **D3**: the underground stays a side-view cross-section per nest.
- Sources:
  - `docs/spec.md` §3 (layers table, 1 cm cells, up to 2 m deep, moisture, winter chamber depth),
    §5 (founding, digging, chambers table, ventilation, dig pheromone), §11 (nest view, blueprint
    tool, inspect any cell), §13 (tick order, hierarchical flow field, digging and collapse rule,
    budgets).
  - ADR-001 (100 ms tick, 7,200 ticks per game day, 28-day year), ADR-002 (integer maths, RNG,
    hash), ADR-003 (columns, layer column 7, scheduler), ADR-004 with both addenda, ADR-005 (data
    kinds, unit suffixes), ADR-008 §b (the M1 nest) and its as-built addendum, ADR-009 (multi-nest
    model, owner addendum 2026-11-29).
  - Code at main `8f59abc`: `packages/sim/src/{nest,nest-walk,spatial-hash,world,scenario,store,
    trophallaxis,fields,sim,layout-version}.ts`, `packages/protocol/src/{versions,visual,
    world-objects,snapshot-layout,aggregates-v3,input-log}.ts`,
    `packages/render/src/{nest-geometry,renderer}.ts`.
- Values: this ADR fixes structure, formats, rules and ownership. Numbers are marked *tuning*
  (design value in `tuning.json`), *des* (placeholder the content lane replaces in
  `docs/design/m2-nest-numbers.md`) or are constants of the format.

## Summary of decisions

| # | Decision |
| --- | --- |
| 1 | Each nest row owns one **dense** cross-section grid of 1 cm cells: width up to 512 cm, depth up to 200 cm below the ground line plus 32 rows of mound headroom above it. Two hashed byte planes per cell: `soil` (material and grains left) and `mark` (tag, dig mark, fill mark, wet). Planes are allocated at load for every nest row the scenario may use, never in the tick. Dirty bits per 64 × 64 chunk drive streaming and the renderer, not storage. |
| 2 | M1's flat chamber becomes **excavated cells with painted tags**. A zone is the set of air cells whose tag equals the zone kind, so `zoneAt` stays one array read and the M1 zone rectangles of a legacy scenario become tag rectangles inside one carved chamber. Rooms (chambers) are derived connected regions used for climate, UI and room tagging. |
| 3 | Entrances are registered ground-row cells, each linked to one surface entrance row whose position follows the nest's section axis. A nest has 1..4 entrances; `MAX_ENTRANCES` rises to 64. Crossing stays a teleport that resets the home vector. |
| 4 | Navigation underground uses **exact distance fields** (u16, one per target class, up to 8 per nest) over air cells, plus direct steering inside a room. Fields are a pure function of the planes: opening a cell updates them by decrease-only relaxation, closing a cell recomputes them, both inside the same tick. They are derived, never hashed or saved. Movement is a swept cell test. Tunnels slow crowded ants; rooms do not. |
| 5 | Digging is task DIG (id 5): walk the DIG field to a marked face, remove grains (8 per cell) at a material-dependent rate, carry each grain out (carried type 6 SOIL), drop it at the entrance's mound. Every 8 grains add one mound cell in the headroom. Soil grains are conserved (invariant test). Player marks come from a new `blueprint` intent (log kind 7); colonies also mark cells by rule when crowded. |
| 6 | Collapse: at a trigger (rain start and every rain check, vibration event), every ceiling run wider than its material span at the current moisture falls into the column below as LOOSE soil; ants and brood in filled cells die (new cause BURIED). Flooding: a per-nest groundwater level (hashed) rises with rain; cells below it and cells with the WET bit are flooded and drown their occupants at a hazard. |
| 7 | Climate per room is structural: depth, mound above, entrances and distance to them, biome temperature and groundwater. It is a pure function of state, recomputed at topology commits and on the environment cadence. M2 uses it for brood placement (nurses carry brood, carried type 5) and a CO₂ slowdown; brood development by temperature waits for M3.1. |
| 8 | Founding: the queen spawns on the surface, walks to the `nestSite` intent's point (the intent's first use), digs a shaft and a chamber, seals the shaft, raises nanitics from her reserves, and workers dig the seal open. A surface hazard can kill her before she seals in; that ends the run. |
| 9 | Versions: protocol 5 (`soil` message, `blueprint` intent, `inspectCell`, save messages of ADR-007), snapshot layout 4 (entity byte `carried`, aggregate words 448–511, brood detail bit), entity layout 3 implemented for real (the `nest` column, `size` in 0.1 mm, `contactTick` hashed), input log 5 (kind 7), world objects format 4. New hash section SOIL (tag 11); NESTS, WORLD, COLONY and EVENTS grow. |
| 10 | Budget: `bench-20k-nest` (20,000 adults in a dug nest, 200 diggers) at most +1.0 ms mean over `bench-20k-living`, absolute gate 10 ms mean in Node on an idle machine as ADR-008 §k X1; worst tick with a full field recompute ≤ 5 ms. Memory about 37 MB in the worst case (16 nests at the largest section, mostly derived fields), under 2 MB for the M2 default. |
| 11 | Nests stay `NestTable` rows with layer `2 + row` and up to 16 rows, so ADR-009's colony-owns-1..16-nests model drops in later without format changes. |
| 12 | Eleven work packages (§15); the protocol contract P2 lands first; sim lanes start after the M1 exit gate. |

---

## 1. Context and options

M1 has one rectangular chamber per colony on layer `2 + nest` in the side-view frame (ADR-008
§b.1), zones as rectangles, a portal on the top edge and direct steering to targets. Spec §3
and §5 need a real underground: soil with hardness and stability, digging grain by grain,
tunnels and chambers the player tags, collapse, flooding, climate per chamber, a founding
phase, and the spec §13 "hierarchical flow field toward the nest entrance, recomputed only when
tunnels change".

**Underground model** (D3): (A) side cross-section per nest, 1 cm cells (spec §3); (B) 3D voxels;
(C) an abstract graph of chambers and tunnels. A keeps digging readable and costs about a
hundredth of B's memory (spec §3); C cannot show grain-by-grain digging or collapse. **A.**

**Grid storage:** (a) dense planes per nest; (b) a sparse chunk pool like `FieldSet`. A whole
section of 512 × 232 cells is 116 k cells, 232 KB for two byte planes, and every cell can be dug,
so sparsity saves nothing and adds an indirection per cell read. **Dense, with chunk dirty bits
for streaming.**

**Navigation:** (i) per-ant path search; (ii) a room graph with next-hop tables; (iii) one
distance field per target class. (i) allocates and scales with ants. (ii) needs a stable
partition of tunnels into nodes, which digging changes cell by cell. (iii) is one u16 read per
neighbour, its cost is paid only when the topology changes, and the classes are few (exit, the
tagged room kinds, dig faces). **(iii), with direct steering inside a room** as the second level
of the spec's hierarchical field.

---

## 2. Frames, layers and nest rows

- **Layers** unchanged (ADR-003 column 7): 0 surface, 1 indoor (M5), `2 + row` for nest row
  `row`. `MAX_NESTS` in `packages/sim/src/nest.ts` rises from `MAX_COLONIES` (8) to 16, equal to
  the protocol's value; layers 2..17 are used.
- **Section frame** (pu, 1/256 cm): x to the right, y down, origin at the left end of the
  **ground line**. Cell `(cx, cy)` covers `[cx·256, cx·256+256) × [cy·256, cy·256+256)`. Soil rows
  are `cy = 0 … D−1` (D = section depth in cm, ≤ 200). Mound headroom rows are
  `cy = −32 … −1`. The plane index of `(cx, cy)` is `(cy + 32) × Wa + cx`, where `Wa` and `Ha` are
  the allocated width and height rounded up to 64.
- Cells outside the logical section (`cx ≥ W`, `cy ≥ D`, padding up to `Wa`, `Ha`) are BEDROCK:
  not passable, not diggable, never streamed. Ants never stand in headroom rows; those rows exist
  for the mound and climate only.
- **Section axis.** A nest row stores a surface anchor `(ax, ay)` (pu) and an axis heading `axis`
  (u16 binary angle). Section x maps to the surface point `anchor + x × (cos, sin)(axis)` through
  the cos and sin lookup tables (ADR-002 §4). Entrance positions on the surface come from this
  map (§5), so the two views agree.
- **NestTable** gains, per row: `active` (u8), `foundedTick` (u32), `state` (u8: 0 inactive, 1
  founding dig, 2 sealed, 3 open), `sectionW`, `sectionD` (cells), `anchorX`, `anchorY`, `axis`,
  `groundwaterY` (pu), entrance list (up to 4 indices into the world entrance table, 255 =
  none), counters (cells dug, grains to mound, collapses, cells collapsed). Rows are written in
  ascending index and never compacted (spike note, `docs/design/spike-two-nest.md` §4). The
  M1 fields `widthPu`, `heightPu`, `portalX`, `portalY` and the zone rectangles go: zones live in
  the tag plane (§4), entrances replace the portal (§5).

---

## 3. Soil grid

### 3.1 Materials (ids fixed forever)

| Id | Material | Passable when dug | Diggable | Support | Notes |
| --- | --- | --- | --- | --- | --- |
| 0 | AIR | yes | — | — | excavated or open |
| 1 | TOPSOIL | | yes | span rule | fast; collapses when dry or over-spanned (spec §5) |
| 2 | CLAY | | yes | span rule | slow, stable, drains slowly (floods) |
| 3 | SAND | | yes | span rule | fast, unstable |
| 4 | LOOSE | | yes | span rule | mound, backfill, seals, collapse debris; fastest |
| 5 | ROOT | no | no | anchors a ceiling run | impassable (spec §5) |
| 6 | STONE | no | no | anchors a ceiling run | impassable; heat store (§10) |
| 7 | WOOD | no | only with a species mechanic | anchors | rotting wood, carpenter species (none in the MVP) |
| 8 | BEDROCK | no | no | anchors | outside the section and padding |
| 9–15 | reserved | | | | |

Per-material values live in a new data kind **`materials.json`** (ADR-005 §1 pattern: schema,
`schemaVersion: 1`, unit suffixes, sources where a number describes nature, design values
otherwise): `grainDigS` (sim seconds for one worker to loosen one grain at 25 °C), `spanDryCm`,
`spanMoistCm`, `spanWetCm`, `drainageCmPerGameDay`, `heatStoreRatio`, `diggableFlag`,
`passableWhenDugFlag`. All *des* until the content lane sets them.

### 3.2 Cell packing (two hashed planes, Uint8 each)

| Plane | Bits | Meaning |
| --- | --- | --- |
| `soil` | 7–4 | material id |
| | 3–0 | grains left, 0..8 (`grainsPerCell` = 8, spec §5). AIR has 0. A cell with grains > 0 is solid |
| `mark` | 7–4 | tag (zone kind 0..15, §4). On an air cell: its current tag. On a solid cell with DIG_MARK: the tag it gets when dug |
| | 0 | DIG_MARK: diggers should open this cell |
| | 1 | FILL_MARK: workers should fill this air cell (seals, §7.4) |
| | 2 | WET: perched water from rain (§9.2) |
| | 3 | reserved |

The same two bytes per cell go on the wire (§11.2), so streaming a chunk is a row copy.

### 3.3 Generation

- At load, every nest row the scenario declares (`maxNests`, default 1, ≤ 16) gets its planes
  allocated at the scenario's largest section (`sectionWidthCm` ≤ 512, `sectionDepthCm` ≤ 200),
  so founding and later budding never allocate in the tick.
- A section is filled when its row becomes active (load or founding), from the scenario's
  **`soil` block** until ADR-009 D1 moves it into biome files: depth bands
  `[{ toDepthCm, materialWeights }]`, stones `{ perSquareMetreCount, radiusMinCm, radiusMaxCm }`,
  roots `{ perMetreCount, lengthMinCm, lengthMaxCm, maxDepthCm }`, `groundwaterDepthCm`,
  `moistureBaseFraction`. Draws are `rand(seed, WORLDGEN, 0, row × 65,536 + k, j)` in a fixed
  order (bands row by row, then stones, then roots), integer maths only, writing into the
  preallocated planes.
- Generated cells start with 8 grains.

### 3.4 Memory

| Item | Per nest at 512 × 232 | 16 nests |
| --- | --- | --- |
| `soil` + `mark` planes (hashed) | 232 KB | 3.7 MB |
| room id plane (u16, derived) | 232 KB | 3.7 MB |
| distance fields, 8 × u16 (derived) | 1.86 MB | 29.7 MB |
| spatial-hash buckets for the section (4 cm) | 7.4 k buckets | 119 k buckets |

The M2 default (one 256 × 200 section, 2 rows allocated) is under 2 MB. The worst case is the
16-row world of ADR-009 at the largest section; if that ever matters, fields drop to 2 cm cells
for sections wider than 256 cm (a later change, layout bump).

---

## 4. From the M1 chamber to excavated, tagged rooms

### 4.1 Tags replace zone rectangles

- A **tag** is a zone kind (`ZoneKind`, `packages/protocol/src/world-objects.ts`) stored per air
  cell: QUEEN 1, BROOD 2, STORE 3, MIDDEN 4 (reserved underground, the M1 midden stays outside),
  ENTRY 5, PUPA 6, GUARD 7, GRANARY 8, GARDEN 9, WASTE 10, and 11 WINTER (new, M3.8; spec §5
  winter chamber). 0 is general.
- `zoneAt(nest, x, y)` reads the tag nibble of the cell: −1 for a solid or out-of-section cell,
  else the tag. Same cost as M1 (one byte read).
- `zoneKindM1` (PUPA → BROOD, GUARD → ENTRY) stays until the lanes that give PUPA and GUARD their
  own behaviour remove it (M2-C for PUPA).
- Tags are painted by the player (`blueprint` TAG and TAG_ROOM, §7.5) or by rule (founding
  chamber §8, colony expansion §7.3). A newly dug cell takes the tag stored in its mark (the
  blueprint's intended tag), never a neighbour's, so a tunnel dug out of the queen room does not
  become queen room.

### 4.2 M1 queries over the planes

| M1 query (`nest.ts`) | M2 rule |
| --- | --- |
| `zoneAt` | tag nibble (above) |
| `zoneIndexOfKind`, `zoneCentre` | per nest and tag: a derived bounding box and cell count of the cells with that tag, rebuilt at topology and tag commits; the centre is the box centre snapped to the nearest tagged cell in scan order |
| `pointInZone(kind, word)` | draw 0 uses M1's formula on the tag's bounding box (`x0 + floor(lo16 × w / 65536)`, same for y); if that cell does not carry the tag, up to 7 more words `rand(…, draw + k)` from the caller's key; then the first tagged cell in scan order. For a rectangular tag region draw 0 always hits, so M1 results are unchanged |
| `pointInChamber(word)` | the same rule over air cells of the ant's current room (§10.1), else over the nest's air bounding box |
| `clampToChamber` | replaced by the swept cell test (§6.1) |
| `nearPortal`, `crossToNest`, `crossToSurface` | per entrance (§5) |
| `hashLayers` | one grid per allocated nest row over its whole section (§6.4) |

### 4.3 Legacy scenarios (`m1-*`, benches)

The scenario loader turns the M1 `nest` block into a **prebuilt section**: the soil block's
material everywhere (default TOPSOIL when the scenario has none), the chamber rectangle carved
to AIR with its top edge at the ground line (depth 0, so the chamber frame equals the M1
frame), each zone rectangle painted as its tag, and the portal cell registered as entrance 0
of the nest. The ground skin above row 0 never falls (§9.1), so a chamber at depth 0 is stable.
Section width = `max(256, chamber + 64)` cm, depth = `max(chamber + 32, 64)` cm. M1 scenarios
then need no data edit, and their bands must hold (the hash changes by layout; reported).

---

## 5. Entrances and portals

- An **entrance** is a ground-row cell `(cx, 0)` of a nest, registered in the world's entrance
  table. Only registered cells link the layers; other air cells in row 0 are closed by the ground
  skin. Its surface position is the section axis map of `cx + 0.5` (§2).
- `WorldTables`: `MAX_ENTRANCES` 16 → 64; each row gains `nest` (u8), `cellX` (u16) and `flags`
  (bit0 open, bit1 sealed, bit2 main) and `moundGrains` (u16, grains dropped but not yet a
  cell). Rows are appended in the lowest free index and never compacted; a sealed entrance keeps
  its row. A nest has at most 4 entrances (`MAX_ENTRANCES_PER_NEST`); 16 × 4 = 64.
- **Opening.** When a digger opens a row-0 cell from below (or the founding queen from above,
  §8), the cell becomes an entrance if the nest has fewer than 4 open or sealed entrances and no
  entrance within `entranceMinSpacingCm` (*tuning*, 8). Otherwise the cell is refilled by rule:
  it gets FILL_MARK so the colony closes it.
- **Crossing** stays a deterministic teleport in the interactions phase (ADR-008 §b.2), now per
  entrance:
  - surface → nest: a homeward ant within `entranceRadiusCm` of any **open** entrance of its
    nest lands in that entrance's cell, heading down, home vector reset to `cell − pos`;
  - nest → surface: an ant leaving (LEAVE, CARRY_OUT, undertaker CARRY) that reaches an open
    entrance cell appears at that entrance's surface point, home vector 0.
  - The home vector on the surface points to the entrance the ant left by; on return it may enter
    any open entrance of its nest. This matches ADR-009 §3.4 drift for later multi-nest play.
- The entity column `nest` (§11.1) says which nest an ant belongs to; nothing keys a nest by
  colony any more (`nestOfColony` call sites switch to the ant's `nest`, spike note 4).

---

## 6. Navigation

### 6.1 Movement and collision

- Ants move freely through air cells in any direction; there is no gravity for ants, brood or
  corpses (a 5 mm ant clings to any surface of a 1 cm cell). Brood and corpses stay where they
  are put.
- **Swept cell test.** A step from `p` to `q` on a nest layer walks the cells crossed by the
  segment (integer DDA, at most `ceil(|q − p| / 1 cm) + 1` cells: 3 at 10× far stepping). At the
  first solid cell the ant stops at the last air cell's edge and its heading reflects on the
  blocked axis (both axes at a corner), as the M1 clamp did. This is the swept rule ADR-009 §7.3
  asks for, applied underground from M2.
- **Tunnel congestion** (spec §5): a cell is *tunnel* when it is air but not in a room (§10.1).
  In tunnel cells the M0/M1 crowd slowdown applies with a capacity of
  `tunnelAntsPerCmWidth` × local width (1 or 2 cells) per 4 cm bucket (*tuning*); rooms keep
  `nestCrowdSlowdown = false`. So narrow tunnels jam under load.

### 6.2 Distance fields (second level of the hierarchy)

- Per nest, up to 8 fields of u16 cost (orthogonal step 2, diagonal 3, no corner cutting; 65,535 =
  unreachable, 65,534 = saturated):

  | Field | Seeds |
  | --- | --- |
  | 0 EXIT | open entrance cells |
  | 1 QUEEN | QUEEN-tagged cells |
  | 2 BROOD | cells of the preferred brood room (§10.3) |
  | 3 PUPA | cells of the preferred pupa room |
  | 4 STORE | STORE-tagged cells |
  | 5 DIG | air cells next to a DIG_MARK cell, and air cells with FILL_MARK |
  | 6 ENTRY | ENTRY- or GUARD-tagged cells |
  | 7 spare | GRANARY (MS) or WINTER (M3.8) |

- **Fallbacks** when a field has no seeds: BROOD → QUEEN, PUPA → BROOD, STORE → QUEEN, ENTRY →
  EXIT, QUEEN → the room nearest the main entrance by EXIT distance. A colony that never tags
  anything still works around its founding chamber.
- **Exactness and purity.** Fields hold exact shortest-path costs, so they depend only on the
  planes (and the derived seed sets), not on how they were computed. Opening a cell: decrease-only
  relaxation from that cell (a bounded BFS with a fixed queue order). Closing a cell (collapse,
  fill, seal) or a seed-set change: full recompute of the affected fields of that nest. Both run in
  the **topology commit** at the end of the phase that changed the planes, so at every tick
  boundary fields are a function of the hashed state. That is why they need no hash and no save
  (ADR-007 §2).
- **Use.** An ant steers toward the neighbour cell with the lowest cost (ties: fixed order N, E,
  S, W, NE, SE, SW, NW), through `NestWalker.steer` with the existing turn limit and noise. A
  target point in the ant's own room (same room id, §10.1) is steered to directly, as in M1.
  Targets in unlisted space (a corpse in a tunnel) are found by local search through the
  spatial hash while walking; undertakers and idle ants pass through tunnels on their way to the
  EXIT and tagged rooms.
- **Nest pheromone fields:** none in M2 (ADR-008 §b.4 stays). The spec's dig pheromone becomes the
  DIG field plus the DIG stimulus; brood hunger and the queen signal stay stimuli. `FieldSet`
  keys already carry the layer, so nest fields can come later without a key change.

### 6.3 Home vector per layer

Unchanged in meaning: relative to the entrance used on the surface, relative to the entrance cell
in the nest; reset at every crossing (ADR-008 §b.2). Underground it is kept current by path
integration but steering uses fields; it is the fallback when a field is unreachable (for
example while every entrance is sealed, when leavers wait at the seal).

### 6.4 Spatial hash

`LayeredSpatialHash` builds one 4 cm bucket grid per allocated nest row over its whole section
(soil rows only), at load, so founding and budding need no rebuild of the bucket index space.
Inclusion rules of ADR-008 §b.3 are unchanged.

---

## 7. Digging, mound, sealing and the blueprint intent

### 7.1 DIG task (lane 4, task id 5; ADR-008 §e.1)

| State (`taskState`) | Rule |
| --- | --- |
| 0 TO_FACE | follow the DIG field to an air cell next to a DIG_MARK cell (or onto a FILL_MARK cell, §7.4) |
| 1 EXCAVATE | pick the marked neighbour cell in fixed order (N, W, E, S of the ant's cell); wait `round(grainDigS × 10 × moistureFactorQ8 / 256)` ticks; remove one grain from the cell; carry it (`carriedType` 6 SOIL, `carriedAmount` = material id) |
| 2 CARRY_OUT | follow the EXIT field; cross at the entrance |
| 3 DUMP | on the surface: walk to a point within `moundRadiusCm` of the entrance (draw `rand(seed, DIG, tick, id, 0)`), drop: the entrance's `moundGrains` + 1; at 8 grains one mound cell is placed (§7.2) |
| 4 RETURN | home vector back to the entrance, cross, back to TO_FACE or IDLE by the evaluation |

- A cell whose grains reach 0 becomes AIR with the tag from its mark (§4.1); its DIG_MARK clears;
  topology commit.
- Several diggers may work one cell; each grain is removed by exactly one EXCAVATE completion
  (the cell's grain count is read and decremented in slot order inside the interactions phase).
- If the colony has no open entrance (sealed), CARRY_OUT drops the grain on the nearest
  FILL_MARK cell instead, or holds it in TO_FACE; no grain is created or lost.
- **Stimulus** (ALLOC, per nest; ADR-008 §e.2 form):
  `255 × min(1, markedFaceCells / ((diggersEngaged + 1) × cellsPerDigger))` with
  `markedFaceCells` = DIG_MARK cells next to air plus FILL_MARK cells (counted at the topology
  commit). Engaging diggers lowers it, as for nurses.
- Age band: digging is an inside-to-outside task; it uses the forager age bias half-way (*des*).

### 7.2 Mound

- Grains dumped at an entrance accumulate in its `moundGrains`. Every 8 grains place one LOOSE
  cell in the headroom above the entrance's section x: in the lowest headroom cell of the column
  in `[cx − moundHalfWidthCm, cx + moundHalfWidthCm]` whose height stays within one cell of both
  neighbours (angle of repose), first in order of distance from `cx`, ties to the left. The
  entrance column and its two neighbours stay open (a crater mound). A full headroom keeps the
  grains in `moundGrains` (counted).
- The surface sees the mound through world objects (`moundCells` per entrance, §11.3); M3 may use
  it as terrain.
- **Soil conservation invariant:** grains in solid cells + grains carried + `moundGrains` + 8 ×
  mound cells is constant for a nest, except for cells created at generation. A unit test runs it
  through digging, sealing and collapse.

### 7.3 Colony-chosen digging (no player marks)

Every colony window (10 ticks, colony phase), per active nest with an open state:

- **Crowding** `= (adults + brood inside) × nestAreaPerEntityCm2 / airCellsOf(tagged rooms)`
  (*tuning* `nestAreaPerEntityCm2` exists, ADR-008 §b.1).
- If crowding > `expandAboveRatio` (*tuning*) and `markedFaceCells` < `autoMarkCellsMax`, the
  colony marks up to `autoMarkCellsPerWindow` solid cells on the boundary of the most crowded
  tagged room (most crowded = highest entities per air cell, ties lowest room id), with that room's
  tag, preferring the side away from the nearest entrance (deeper first), skipping cells that
  would make a ceiling run exceed the span at the moist value (so the colony does not dig its
  own collapse). A missing kind (no BROOD or no STORE room) is created first: a 6 × 4 cm block
  (*des*) one tunnel of `autoTunnelCm` away from the QUEEN room, at the first candidate in a
  fixed order of directions.
- Player marks take priority: while player DIG_MARK cells exist, auto-marking adds none.
- M4 AI colonies use the same rule (spec §13: AI colonies run the same sim).

### 7.4 Sealing and filling

- FILL_MARK on an air cell asks workers to fill it. A digger in TO_FACE that reaches a FILL_MARK
  cell takes grains from the nearest entrance's `moundGrains` (sealing from the inside uses the
  grains it just carried, so a digger with a SOIL load fills first) and adds them to the cell
  until it holds 8 grains of LOOSE; then FILL_MARK clears and the topology commit runs.
- Sealing an entrance = FILL_MARK on its cell and the cell below it. A sealed entrance gets flag
  bit1 and closes (EXIT field loses the seed). Digging the LOOSE cell out again reopens it.

### 7.5 `blueprint` intent (protocol 5, log kind 7)

```ts
interface BlueprintIntent {
  kind: 'blueprint';
  nest: number;        // nest row 0..15
  op: 0 | 1 | 2 | 3 | 4; // 0 MARK_DIG, 1 UNMARK, 2 TAG, 3 TAG_ROOM, 4 SEAL
  tag: number;         // zone kind for MARK_DIG and TAG/TAG_ROOM (0 = general / clear)
  x0: number; y0: number; x1: number; y1: number;   // cells, section frame, half-open rectangle
}
```

- Payload 12 bytes: `u8 nest, u8 op, u8 tag, u8 0, i16 x0, i16 y0, i16 x1, i16 y1`.
- Generic bounds (log reader): nest < 16, `0 ≤ x0 < x1 ≤ x0 + 64 ≤ 512`, `−32 ≤ y0 < y1 ≤ y0 + 64 ≤
  200`, tag ≤ 15. Scenario bounds (replay and host): the nest row is active and owned by the
  player colony, the rectangle lies in the section.
- Effects (applied in phase 1, bounded by the 64 × 64 rectangle):
  - MARK_DIG: every diggable solid cell gets DIG_MARK and the tag; cells that would make a ceiling
    run longer than the dry span are still marked (the player may dig a collapse);
  - UNMARK: clear DIG_MARK and FILL_MARK;
  - TAG: set the tag on air cells;
  - TAG_ROOM: flood fill from `(x0, y0)` over the cells of its room (§10.1; a tunnel cell tags
    only itself), set the tag;
  - SEAL: `(x0, y0)` must be an entrance cell; mark it and the cell below with FILL_MARK.
- Validate, then log, then apply (ADR-004 addendum §7). The UI's blueprint tool (F-N) sends one
  intent per drag rectangle, split into 64 × 64 pieces.

---

## 8. Founding phase (M2.8)

Start kind `founding` in the scenario (`nest.mode: "founding"`; legacy scenarios are
`"prebuilt"`). Founders: one queen, no workers, no brood.

| Queen founding state (queen ledger, COLONY section) | Rule |
| --- | --- |
| 0 LANDED | spawns on the surface at the scenario's landing point, wings shed (no flight model). Waits for a `nestSite` intent up to `foundingPickTimeoutS` (*tuning*), else digs where she is |
| 1 WALKING | walks on the surface to the site at `queenWalkSpeedCmS` (species *des*) |
| 2 DIGGING | the lowest inactive nest row becomes active: section filled (§3.3), anchor = site, axis = the scenario's (default east), `state` 1. She opens the ground-row cell under her (entrance, main), then digs a shaft of `foundingShaftDepthCm` and a chamber of `foundingChamberWidthCm × foundingChamberHeightCm` (species *des*), tagged QUEEN. She removes grains like a digger at `queenDigRatio` of the worker rate and drops them at the shaft top (`moundGrains`), without walking to the surface for each grain |
| 3 SEALED | she seals the shaft (FILL_MARK on the two top cells, filled from `moundGrains` at her rate); nest `state` 2. She lays and raises the first brood from her reserves: at founding she holds `foundingReserveUgSugar` in `reserve` (above the normal cap while founding) and `foundingProteinUgPrey` in her protein buffer (`broodFed`), both counted as initial stock in the energy ledger. While sealed she feeds larvae herself from these (the ADR-008 addendum `directFeeding` path, limited to the queen) |
| 4 NANITICS | the first `naniticCount` eclosions are nanitics: size drawn at `naniticSizeRatio` of the worker size (`size` column, 0.1 mm), crop and lifespan scaled by the same ratio (*des*). When `naniticsToOpenCount` workers exist, the colony marks the seal with DIG_MARK (rule, not the player) |
| 5 OPEN | the seal is dug out; nest `state` 3; normal colony |

- **Threats** (plan M2.8: "threats end the run"): until SEALED the queen on the surface or in an
  open shaft has `foundingHazardPerGameHour` (*des*), drawn per physiology visit
  (`rand(seed, FOUND, tick, id, 0)`); death cause PREDATION (3). M3 and M4 replace the hazard with
  real predators and rivals.
- **Run end.** When a colony has no queen, no workers and no brood, `COLONY.ended` is set with the
  tick and the cause of the last death; aggregates 463–464 show it (§11.4). The sim keeps
  ticking; the UI shows the end state (F-N).
- `nestSite` (log kind 6, protocol 4) gets its first use here: valid in states LANDED and WALKING
  for the player colony, ignored afterwards (still logged, so replays match). Its payload is
  unchanged. Validation: inside the world and at least `entranceMinSpacingCm` from every other
  entrance; the sim adds a scenario-bounds case to `validateIntent`.

---

## 9. Collapse and flooding (M2.4)

### 9.1 Collapse

- **Moisture class** of a cell (dry 0, moist 1, wet 2): moist by default
  (`moistureBaseFraction` of the soil block above `moistThreshold`, else dry); wet while rain is
  active for cells within `rainWetDepthCm` of the ground or of an open entrance, for cells with
  WET, and for cells at or below the groundwater level. Pure function of state.
- **Span rule** (spec §5 and §13), evaluated only at a trigger:
  - a *ceiling run* is a maximal horizontal run of air cells in row `y + 1` whose cells in row `y`
    are diggable solids; ROOT, STONE, WOOD and BEDROCK cells in row `y` split runs (they anchor);
  - its span `S = min over its ceiling cells of span(material, moisture) × ceilingSpanRatio`
    (species, *des*);
  - if the run is longer than `S` cells, its ceiling cells farther than `S / 2` from both run ends
    are unstable.
  - The ground skin above row 0 never falls (legacy chambers at depth 0 stay stable).
- **Triggers:** a `rain` scenario event starts (and every `rainCollapseCheckTicks` while it
  lasts), and a `vibration { nest }` scenario event. M3.2 weather and M5 humans call the same
  trigger later.
- **Fall:** unstable cells are processed top row first, then by x. Each becomes AIR (tag cleared),
  and its grains land as LOOSE in the lowest air cell of its column above the first solid cell
  below. Workers, queens and brood whose cell is filled die with cause **BURIED** (new
  `DeathCause` 13); corpses in it are removed and counted as buried. One pass per trigger;
  cascades show at the next trigger. Topology commit at the end.
- Exit test "A chamber wider than the span collapses in the rain test" (plan M2): scenario
  `m2-rain-collapse` with one chamber wider than the moist span and one narrower; after one rain
  event the wide one has fallen cells, the narrow one none.

### 9.2 Flooding

- **Groundwater.** Each nest row holds `groundwaterY` (pu, hashed). Base: the soil block's
  `groundwaterDepthCm`. While rain is active it rises toward `base − rainGroundwaterRiseCm` at
  `groundwaterRiseCmPerGameHour`; after rain it falls back at the section's mean
  `drainageCmPerGameDay` (by the materials of the cells between it and the base). Updated on the
  environment cadence (every 50 ticks, staggered by nest row; spec §13 step 2).
- **Perched water.** While rain is active, a room (§10.1) whose floor cells are mostly CLAY and
  which an open entrance reaches by the EXIT field gets WET on its lowest air row per
  `clayPondRowsPerGameHour`, up to its height; after rain WET rows clear from the top at the clay
  drainage rate. WET is a cell bit, so it survives room renumbering and saves.
- **Effect.** An ant or brood item in a flooded cell (WET, or at or below `groundwaterY`) has
  `drownHazardPerGameHour` (adults) or `broodDrownHazardPerGameHour` (*des*) per physiology visit;
  death cause DROWNING (5). Flooded rooms are excluded from brood preference (§10.3), so nurses
  carry brood out. Fields ignore water (no recompute per rain tick).

---

## 10. Rooms, climate and brood placement (M2.6)

### 10.1 Rooms (derived)

- An air cell is *open* when some 3 × 3 block of air cells (`roomMinWidthCells` = 3, *tuning*)
  contains it. Rooms are the 4-connected components of open cells with at least `roomMinCells`
  (*tuning*, 16) cells; other air cells are tunnel.
- Room ids: 1.. in order of each room's first cell in row-major scan; at most 64 per nest
  (`MAX_ROOMS_PER_NEST`), the rest are id 0 (unlisted). The id plane (u16) and a room table
  (cell count, bounding box, centroid, floor material mix, dominant tag, entrance distance) are
  rebuilt at each topology commit of that nest. Derived, not hashed.
- Rooms are what the UI outlines, what TAG_ROOM fills, what climate is computed for and what
  `pointInChamber` samples.

### 10.2 Climate per room (structural, spec §5 "ventilation and heat … coarsely per chamber")

All values are pure functions of the planes, the nest row's scalars, the biome temperature and
(from M3) the tick, recomputed at topology commits and on the 50-tick environment cadence:

- **Temperature** (°C × 256): `T = Tsurf + (Tdeep − Tsurf) × depthCurveQ16[depthCm] / 65536 +
  moundBonus × moundCellsAbove / moundRef + stoneBonus` (lookup table, no `exp`; ADR-002 §4).
  Until M3.1, `Tsurf` is the scenario's constant (today `m1TemperatureC`), and `Tdeep` = `Tsurf`
  − `deepCoolingC` (*des*), so depth matters already.
- **Humidity** (Q8): `soilMoisture + depthGain × depth + groundwaterGain × proximity`, clamped.
- **CO₂** (Q8): `ventLoad = airCellsOfNest / (openEntrances × airCellsPerEntrance)` plus
  `exitDistanceGain × EXIT distance of the room centroid`. Spec: "too few shafts in a big nest
  slows everything inside". No occupancy term: occupancy is not a function of structure, and
  keeping climate structural keeps it out of the hash and the save.
- **Effect in M2:** nest-layer speed × `co2SpeedQ8[co2Q8]` (lookup, *tuning*); brood placement
  (§10.3). Brood development by temperature (Q10) is M3.1: until then the development factor stays
  1, as in M1 (ADR-008 §b.1).

### 10.3 Brood placement and carrying

- **Preferred rooms** (pure, recomputed with climate): the BROOD-tagged room, not flooded, whose
  temperature is closest to `broodOptimumC` (24–28 °C band, spec §5) with humidity in
  `broodHumidityMinQ8..MaxQ8`, ties lowest room id; the PUPA room is the warmest and driest
  PUPA-tagged room (spec §5), else the preferred BROOD room. These seed fields 2 and 3.
- **Carrying** (carried type 5 BROOD, `carriedAmount` = the brood entity id): NURSE gains states
  4 PICK_BROOD and 5 CARRY_BROOD. At the NURSE evaluation, a nurse without a portion that finds,
  through the spatial hash, an egg or larva outside the preferred BROOD room (including eggs in the
  QUEEN room, spec §5 "eggs are carried out by nurses") or a pupa outside the preferred PUPA room
  picks it up with probability `broodMoveProb` (*tuning*) and follows field 2 or 3; it drops it
  at the first cell of the target room plus a draw inside the room. The carried brood follows the
  carrier's layer and position in the existing follow pass (ADR-008 §f.3), with the brood visual
  bit CARRIED (§11.2).

---

## 11. Protocol, columns, aggregates and versions

### 11.1 Entity layout 3, implemented (sim)

The protocol has declared entity layout 3 since P0 (ADR-004 addendum 2026-11-29); the sim still
runs layout 2. M2-K implements it with this content (ADR-009 addendum 2026-11-29 moves the
species constants to layout 4):

- column 39 `nest` (u8, 255 = none), written by `ants.spawn` from the spawn layer or the founder's
  nest row (spike note 1), kept through eclosion;
- `size` (column 12) in 0.1 mm; the M1 sim writes it from the species body length at eclosion
  (founders too); nanitics are smaller (§8);
- `contactTick` moves from scratch to hashed (column 40), because trophallaxis reads it in later
  ticks (`trophallaxis.ts`: `stamp − ci < bout`), so it is state (ADR-007 §2);
- `carriedType` values 5 BROOD and 6 SOIL in use (ADR-008 §a.1 reserved them);
- `SIM_ENTITY_LAYOUT_VERSION` = 3; the golden is re-pinned once (layout only; reported).

### 11.2 Snapshot layout 4 and the `soil` message (protocol 5)

- **Entity bytes 18:** a new u8 `carried` (the `carriedType`) after `size`. Reason: the worker
  detail nibble is full (ADR-004 addendum 2026-11-29), and "carrying soil" or "carrying brood"
  need no new detail: DIG + carried 6, NURSE + carried 5.
- **Brood visual bit:** detail bit 3 (value 8) = CARRIED for EGG, LARVA and PUPA kinds (larva
  bits 1 and 2 keep their meaning).
- **Queen details:** 2 digging, 3 sealed in (founding states 2–4), 1 walking as today.
- **`soil` message** (`FromWorker { type: 'soil'; tick; buffer }`), sent after `world` and then at
  the 4 Hz status rate when any chunk of an active nest is dirty, and in full when the client asks
  (`{ type: 'soilSubscribe', nest }`, sent when the nest view opens):

  ```
  Int32 header: [format 1, nestRow, layer, sectionW, sectionD, chunkCount, roomCount, 0]
  per chunk:    i32 cx, i32 cy (chunk coords, cy counts from the top of the headroom),
                then 64 × 64 × 2 bytes (soil, mark), row-major
  per room:     12 words: id, tag, cells, x0, y0, x1, y1 (cells), depthCm, temperatureCQ8,
                humidityQ8, co2Q8, flags (bit0 flooded, bit1 preferred brood, bit2 preferred pupa,
                bit3 has unstable ceiling at moist)
  ```

  The renderer keeps one texture per chunk (§11.5).
- **`inspectCell { nest, x, y }`** → `cellInfo` words: material, grains, tag, mark bits, room id,
  flooded, EXIT distance, and the room's climate words (spec §11 "inspect any cell").

### 11.3 World objects format 4

As format 3 plus: `MAX_ENTRANCES` 64; entrance records 7 words `x, y, layer, colony, nest, flags,
moundCells`; nest records keep 51 words with `w` and `h` = section width and depth in pu,
`portalX` = main entrance cell x in pu, `portalY` 0, word 10 flags bit2 founding, bit3 sealed; the
zone slots carry legacy rectangles only (count 0 for M2 nests; tags travel in `soil`). Formats 3,
2 and 1 are still decoded.

### 11.4 Aggregates (words 448–511, player colony, summed over its nests)

| Word | Name |
| --- | --- |
| 448 | CELLS_DUG_CUM |
| 449 | GRAINS_DUG_CUM |
| 450 | GRAINS_ON_MOUND (accumulators + 8 × mound cells) |
| 451 | DIG_MARKED_CELLS |
| 452 | AIR_CELLS (nest area, cm²) |
| 453 | ROOM_COUNT |
| 454 | ENTRANCES_OPEN |
| 455 | ENTRANCES_SEALED |
| 456 | DEEPEST_CM |
| 457 | COLLAPSES_CUM |
| 458 | CELLS_COLLAPSED_CUM |
| 459 | BURIED_CUM |
| 460 | FLOODED_CELLS |
| 461 | GROUNDWATER_DEPTH_CM (main nest) |
| 462 | RAIN_ACTIVE |
| 463 | FOUNDING_STATE (queen state of §8; 6 = run ended) |
| 464 | RUN_END_CAUSE (`DeathCause` of the last death; 0 while running) |
| 465 | NANITICS_ECLOSED |
| 466 | CO2_MAX_Q8 (over listed rooms) |
| 467 | BROOD_ROOM_TEMPERATURE_CQ8 (preferred brood room) |
| 468 | SOIL_CARRIERS |
| 469 | BROOD_CARRIED |
| 470 | INFECTED_COUNT (M2.7) |
| 471–511 | reserved |

`TASK_COUNT[5]` (word 45) already counts diggers. The per-nest block (256–447) is filled for every
active row; `FLAGS` bit2 founding is set in founding states 1–4.

### 11.5 Renderer (nest view)

- Soil: one 64 × 64 texture per streamed chunk (1 texel = 1 cm), colour from material and grains
  left, tag tint, DIG_MARK and FILL_MARK hatching, WET tint; re-uploaded when its chunk arrives.
  At most 32 textures per nest.
- Rooms: outlines and labels from the room table; climate overlay (temperature, humidity, CO₂)
  as a room fill.
- The nest frame of `nest-geometry.ts` becomes the section: soil margins are real soil now; the
  surface strip shows the mound cells.
- Split screen on wide viewports (M2.10, spec §11) keeps the surface camera and a nest camera.

### 11.6 Version bumps

| Constant | Old | New | Why |
| --- | --- | --- | --- |
| `PROTOCOL_VERSION` | 4 | 5 | `soil`, `soilSubscribe`, `blueprint`, `inspectCell`/`cellInfo`, save and load messages (ADR-007 §8), world objects format 4 |
| `SNAPSHOT_LAYOUT_VERSION` | 3 | 4 | entity byte `carried` (`ENTITY_BYTES` 18), words 448–470, brood CARRIED bit, queen details 2–3 |
| `ENTITY_LAYOUT_VERSION` (protocol) | 3 | 3 | unchanged number; the sim's `SIM_ENTITY_LAYOUT_VERSION` goes 2 → 3 with the content of §11.1 |
| `INPUT_LOG_VERSION` | 4 | 5 | record kind 7 `blueprint`; kind 6 `nestSite` accepted by the sim |
| `WORLD_OBJECTS_FORMAT` | 3 | 4 | §11.3 |
| `DeathCause` | 0–12 | + 13 BURIED | §9.1 |
| `ZoneKind` | 0–10 | + 11 WINTER | §4.1 (tag reserved for M3.8) |
| `SAVE_FORMAT_VERSION` | — | 1 | ADR-007 |

---

## 12. Hash sections and determinism rules

| Tag | Section | Change in M2 |
| --- | --- | --- |
| 1 | HEADER | entity layout word 3 |
| 2 | ENTITIES | columns 39 `nest`, 40 `contactTick` |
| 3 | WORLD | entrances: 64-row table, per row `nest`, `cellX`, `flags`, `moundGrains` (written for `entranceCount` rows) |
| 5 | COLONY | founding state and timers per colony, `ended` and its tick and cause |
| 6 | NESTS | per row (all `count` rows, ascending): `active`, `foundedTick`, `state`, section W and D, anchor, axis, `groundwaterY`, entrance list, counters, stores. The zone rectangles leave this section |
| 7 | EVENTS | rain state (active, end tick, intensity) |
| 10 | ALLOC | DIG stimulus inputs per nest |
| **11** | **SOIL** (new) | per active row ascending: row index, W, D, then the `soil` and `mark` bytes of rows −32..D−1, columns 0..W−1 |

- Tag 8 stays unused (ADR-008 addendum). Derived and not hashed: room ids and table, distance
  fields, climate, tag bounding boxes, unstable marks.
- **New `SystemId`s** (`rng.ts`, fixed): 22 DIG, 23 SOIL (collapse, mound), 24 FOUND, 25 DISEASE.
  18–21 stay reserved for ADR-009 (BUD, RELOCATE, CASTE, PROCESS). Soil generation uses WORLDGEN
  (11) with entity `row × 65,536 + k`.
- **Topology commit rule.** Plane changes (dig completion, fill completion, collapse, blueprint
  tags) are applied where they happen, and each nest with a change runs one commit at the end of
  that phase: rooms, tag boxes, fields (relaxation or recompute), climate and preferred rooms,
  face counts. Nothing derived may lag the planes across a tick boundary. A test compares, at
  random ticks, the derived state with a full rebuild from the planes.
- Cell order: every per-cell scan is row-major from the top-left of the section; every per-ant
  choice uses slot order or a counter-based draw, never object iteration.

---

## 13. Performance budget and memory

`bench-20k-nest` (new, M2-E): `m1`-style colony of 20,000 adults and about 26,000 brood in a
prebuilt section of 512 × 200 cm with 12 tagged rooms and 40 m of tunnels, 200 diggers on player
marks, rain off; capacity 65,536. Node, idle machine (CLAUDE.md: quote the load average).

| Phase | Work | Target over `bench-20k-living` |
| --- | --- | --- |
| 4 sensing | section bucket grids (7.4 k buckets more) | +0.05 ms |
| 5 decision | DIG states, field steering for nest movers (about 8,000 movers, 8 u16 reads each) | +0.3 ms |
| 6 movement | swept cell test (≤ 3 cells per step), tunnel slowdown | +0.3 ms |
| 7 interactions | grain removal, mound, fills, brood pick and drop | +0.05 ms |
| 7–8 commits | topology commits: about 0.3 cells opened per second at 1×, relaxation of 8 fields plus room relabel | +0.1 ms amortised |
| 2 env | climate and groundwater every 50 ticks per nest | ~0 |
| — | state hash: 232 KB of planes per active nest every 100 ticks | +0.02 ms amortised |
| | **Total** | **≤ +1.0 ms mean** |

- Gate: `fm bench bench-20k-nest --gate --max-ms 10` (absolute, as ADR-008 §k X1) and the paired
  ABBA comparison of `docs/design/spike-two-nest.md` §1 against `bench-20k-living` reported. Worst
  tick with a full recompute of 8 fields of the largest section (collapse): ≤ 5 ms, measured by a
  unit bench.
- If over: fields every second tick for steering (u16 reads are the cost), fields at 2 cm for
  sections wider than 256 cm, or room relabel only when an opened cell is *open* (3 × 3 rule).
- Memory: §3.4; with ADR-004's snapshot buffers at 65,536 slots (18 bytes per entity in layout
  4: about 6 MB for five slots) the M4 budget of 600 MB is not at risk.

---

## 14. Compatibility with ADR-009 (multi-nest colonies after M5)

- Nests remain `NestTable` rows; `MAX_NESTS` 16, layers `2 + row`, rows never compacted, the
  lowest inactive row is taken when a nest is created (founding now, budding later).
- Every per-nest structure here (planes, fields, entrances, counters, aggregates rows) is indexed
  by nest row, never by colony; the entity column `nest` is in from M2.
- A budded nest (ADR-009 §3.3) will be a founding without a queen walk: section filled, a
  starting chamber carved from the nest template, an entrance registered. §8's row activation is
  the shared path.
- *Eciton*'s mobile bivouac (ADR-009 §7.3) has no section (nest `type` `bivouac`): the row has no
  planes, and its entrance moves. Nothing in this ADR caches an entrance position outside
  `WorldTables`, which keeps that open.
- The `nestSite` intent keeps its payload; its meaning extends from "where the founding queen
  digs" (M2) to "where the next bud goes" (MS).
- Per-nest stimuli, pooled laying and relocation stay ADR-009 S-A/S-B work. M2 keeps one stimulus
  set per colony, which is exact with one nest per colony.

---

## 15. Lane split

Ownership follows CLAUDE.md (sim lanes: `sim`, `tools`, `data`, `eslint.config.js`, `config`;
client lanes: `app`, `render`, `ui`, `protocol`, `e2e`; content lanes: `docs/design` and data
content). Each WP is one worktree and branch, test first, ff-merged after `tester` or `tester-ui`
and `code-reviewer`. ADR-007 §9 lists the save WPs (M2-S, F-S); they are in the order below.

**Order:**

1. Wave 0: the M1 exit (lane M1-COLONY-FIX and the M1 exit gate). No M2 sim lane starts in
   `packages/sim` or `packages/data` before it merges. P2 and C2 may start now.
2. Wave 1: **P2**, **C2**, then **M2-D** once the M1 exit has merged.
3. Wave 2: **M2-K**; **F-N** and **F-S** against the P2 stub.
4. Wave 3: **M2-N**, then **M2-G** (rebases on M2-N); **M2-S** and **M2-H** in parallel.
5. Wave 4: **M2-F**, **M2-C**.
6. Wave 5: **M2-E**, then the M2 balance pass (game-designer with M2-E).

| WP | Owner | Scope | Files owned (exclusive while open) | Needs | Done when |
| --- | --- | --- | --- | --- | --- |
| **P2** Protocol contract | frontend-dev | §11: versions; `soil` and `soilSubscribe` codecs with a chunk and room reader; `blueprint` intent and `LogKind` 7 codec; `inspectCell`/`cellInfo`; world objects format 4 (formats 3–1 still decoded); `ZoneKind.WINTER` 11; `Agg` words 448–470; `ENTITY_BYTES` 18 and the `carried` offset; brood CARRIED bit and queen details; `DeathCause.BURIED`; save header and section framing codecs and the save/load messages of ADR-007 §8; fixtures `snapshot-v4/`, `soil-v1/` | `packages/protocol/**` | this ADR, ADR-007 | protocol tests green; app builds against a v4-tolerant stub |
| **C2** Nest numbers | game-designer | `docs/design/m2-nest-numbers.md`: materials (dig times, spans dry/moist/wet, drainage, heat), garden soil profile, founding values for *L. niger* (reserves, nanitics, shaft and chamber, hazard), climate curves, brood optimum, hazards, crowding ratios, exit bands for `fm nest`; then the content rows in data after M2-D | `docs/design/**`; after M2-D: `packages/data/src/materials.json` values, `lasius_niger.json` founding rows, `soil` blocks of scenarios | this ADR | numbers with sources or *des*; data gates green |
| **M2-D** Data schemas | developer | `materials.schema.json` and `materials.json` (structure, placeholder values); scenario `soil` block, `nest.mode`, section size, landing point, `maxNests`; species `founding` block and `ceilingSpanRatio`; `tuning.json` sections `soil`, `dig`, `collapse`, `water`, `climate`, `founding`, `tunnel`; event kinds `rain` and `vibration`; rules and generated types; `runtime/` conversion; scenarios `m2-founding`, `m2-nest`, `m2-rain-collapse`, `bench-20k-nest` | `packages/data/**` (schemas, rules, generated, scenarios), `packages/sim/src/runtime/**`, `packages/tools/src/{gen-data-types,data-report}.ts` | M1 exit merged | data gates green; legacy scenarios load unchanged |
| **M2-K** Kernel: layout 3 and soil grid | developer (S1) | entity layout 3 (§11.1); `soil.ts` (planes, packing, preallocation, generator, chunk dirty bits, SOIL section); `NestTable` rework (§2) and the M1 query mapping (§4.2); legacy carve (§4.3); entrances table (§5) and crossings per entrance; swept cell movement (§6.1); section grids in the spatial hash; `StateSection` read/write interface in `sim.ts` (ADR-007 §2); SystemIds 22–25; the topology commit hook (empty consumers) | `packages/sim/src/{store,soil,nest,nest-walk,world,spatial-hash,scenario,rng,sim,layout-version}.ts` and tests; `ants.ts` wall and crossing branches only | M2-D; P2 types | M1 bands unchanged on `m1-colony` (hash changes by layout, reported); golden re-pinned once (reported); soil conservation and derived-equals-rebuild tests scaffolded |
| **M2-N** Navigation and rooms | developer (S2) | `rooms.ts` (§10.1), `flowfield.ts` (§6.2: relaxation, recompute, fallbacks), `climate.ts` (§10.2, preferred rooms), tunnel congestion; steering call sites in nurse, undertaker, idle and forager LEAVE/UNLOAD; consumers of the topology commit | `packages/sim/src/{rooms,flowfield,climate}.ts`; steering call sites in `nurse.ts`, `undertaker.ts`, `idle.ts`; `ants.ts` nest steering branch | M2-K | fields equal a reference BFS on random sections; relaxation equals recompute; M1 bands hold on the legacy chamber; a nurse crosses a two-room nest by a tunnel |
| **M2-G** Digging, collapse, flooding | developer (S1) | `dig.ts` (§7.1–7.4: states, stimulus, mound, fills, colony marking); `collapse.ts` (§9.1, BURIED); `water.ts` (§9.2); `events.ts` kinds `rain`, `vibration`; `blueprint` validate and apply; sim `input-log.ts` kind 7; DIG lane stimulus in `allocation.ts` | `packages/sim/src/{dig,collapse,water,events,validate-intent,intents,input-log}.ts`; `allocation.ts` DIG lane only; `ants.ts` DIG branch | M2-N | soil conservation; a marked chamber is dug and its grains form a mound; rain test of §9.1; flooded cells drown; blueprint replay |
| **M2-H** Disease (M2.7) | developer + game-designer | `disease.ts`: `infection` column (ADR-003 column 30) from corpses and waste in rooms, contact spread through existing contacts, grooming, cause DISEASE (8); rules and numbers in C2's file | `packages/sim/src/disease.ts`; a physiology hook in `physiology.ts` | M2-K | spread and grooming unit tests; no effect when no source |
| **M2-S** Save and load, sim side | developer | ADR-007 §2–§6 | ADR-007 §9 | M2-K | ADR-007 §7 tests |
| **M2-F** Founding phase | developer + game-designer | §8: queen founding states, `nestSite` validate and apply, row activation, sealing by the queen, claustral feeding, nanitics, colony opening rule, founding hazard, run end | `packages/sim/src/founding.ts`; founding branches in `queen.ts` and `brood.ts`; `validate-intent.ts` `nestSite` case (after M2-G merged) | M2-G | `m2-founding` reaches OPEN with nanitics in ≥ 18 of 20 seeds (bands from C2); sealed queen conserves energy; run end shows |
| **M2-C** Chambers: brood carrying and climate effects | developer (S2) | §10.3 NURSE states 4–5, carried type 5, follow pass for brood; CO₂ slowdown; PUPA as its own zone | `nurse.ts`, `brood.ts` follow and placement, `ants.ts` follow pass | M2-N, M2-F (`brood.ts`) | brood ends in the preferred room; eggs leave the queen room; brood leaves a flooding room |
| **F-N** Nest view, blueprint tool, founding UI | frontend-dev + ui-designer | §11.5: soil chunk textures, rooms and climate overlay, tags, blueprint tool (dig rectangle, tag room, seal, cancel), split screen, founding site pick and phase banners, run-end screen, inspect cell; i18n EN/SK | `packages/render/**`, `packages/ui/src/{blueprint,founding}/**`, `packages/ui/src/{hud.tsx,view-toggle.tsx,hud-store.ts}`, `packages/ui/src/i18n/**` (shared with F-S: F-N first) | P2; stub soil | tester-ui pass on the stub; real data after M2-G and M2-F; e2e: blueprint intent logged and replayed |
| **F-S** Saves UI and storage | frontend-dev | ADR-007 §8 | ADR-007 §9 | P2 | ADR-007 §7 browser tests |
| **M2-E** Exit scenarios, bench, golden | developer | `fm nest` (founding year, rain collapse, save-continue gate of ADR-007), `bench-20k-nest` in the CI bench gate, a browser e2e that founds, digs and runs a game year at 10×, one `pnpm golden:update` | `packages/tools/src/{nest*,bench}.ts`, `packages/data/src/scenarios*.json` (after M2-D), `e2e/nest*.spec.ts` (with the client lane's review) | all M2 WPs | plan M2 exit gate green; bench gate green |

**Conflict notes:**

1. `ants.ts`: M2-K owns the wall and crossing branches, M2-N the nest steering branch, M2-G the DIG
   branch, M2-C the follow pass. Merge order K → N → G → C; each rebases on the previous.
2. `allocation.ts`: M1-COLONY-FIX first, then M2-G (DIG lane only). M2-S touches only the ALLOC
   section's read function, after M2-G.
3. `nurse.ts`: M1-COLONY-FIX (queen feeding) first, M2-N (steering call sites), then M2-C.
4. `brood.ts`: M2-F (founding and nanitics) before M2-C.
5. `validate-intent.ts`, `input-log.ts`, `intents.ts`: M2-G, then M2-F.
6. `scenario.ts` installer: M2-K owns it; later WPs send a patch request or M2-K adds the call
   when merging (ADR-008 §l note 2).
7. Section read functions (ADR-007 §2) live next to each section's write function; the lane that
   owns the file writes its own `read`. M2-S owns the container, the PENDING and LOG parts, and
   the read functions for M1 sections not owned by an open lane.
8. `packages/ui/src/i18n/**`: F-N first, F-S rebases.
9. Protocol changes after P2 go through the architect, as an addendum to this ADR.

---

## 16. Risks and what to verify first

| # | Risk | Check first | Response |
| --- | --- | --- | --- |
| 1 | Field steering or swept movement costs more than §13 | M2-N unit bench on `bench-20k-nest` before M2-G merges | fields every second tick; 2 cm fields for wide sections |
| 2 | A full recompute after a large collapse spikes the tick | unit bench: 8 fields on 512 × 200 after a collapse ≤ 5 ms | split the recompute into the EXIT field first and the rest at the next commit **of the same tick** (still pure) |
| 3 | Legacy carve changes M1 behaviour beyond layout | `fm colony m1-colony` 20 seeds on M2-K's branch, bands as the M1 exit | adjust the legacy carve (no data edits) |
| 4 | Derived state lags the planes (save divergence) | derived-equals-rebuild test at random ticks; ADR-007 save-continue test | find the missing commit |
| 5 | Colony marking digs into its own collapse or floods | `m2-nest` run for a game year with rain events: no BURIED deaths from colony marks | the span check in §7.3 at the wet value |
| 6 | Founding is too lethal or too safe | C2 bands over 20 seeds | hazard *des* in data |
| 7 | Soil grains leak | conservation test in every M2-G and M2-F test | — |
| 8 | Climate without occupancy feels static | owner review after M2-C | add occupancy as hashed per-room state keyed by the room's first cell (ADR addendum, layout bump) |

---

## 17. Decisions for the owner

| # | Question | Architect's recommendation |
| --- | --- | --- |
| N1 | Should the colony dig by itself when the player marks nothing (§7.3)? | Yes: AI colonies need it, and the founding tutorial can still teach marking. The player can switch it off later with a policy key (not in M2). |
| N2 | Underground climate without an occupancy term (§10.2) | Accept for M2; revisit after playing (risk 8). |
| N3 | Founding hazard as a stand-in for predators until M3/M4 (§8) | Accept; M3.5 replaces it. |
| N4 | Section size default 256 × 200 cm, maximum 512 × 200 | Accept; the content lane may set the garden default. |

---

## Addendum 2026-12-03: M2-D data schemas as built

M2-D (`packages/data`, `packages/sim/src/runtime`) built the §15 row. Where the schema differs
from the text above or from `docs/design/m2-nest-numbers.md` §12:

1. **Species.** `founding` already names the founding mode (`claustral`, M0 data, hashed), so the
   block is **`foundingParams`**; `ceilingSpanRatio` is a top-level species key. Both are
   `x-sourced`. `foundingShaftDepthCm` is an integer (cells). The nanitic mass ratio is derived
   (size ratio cubed, `naniticMassQ16`), not a data key. `foundingQueenMassLossFraction` is not
   in data: it is a field-guide value, and the M1 queen block is hashed by the legacy scenarios.
2. **Materials** (`materials.schema.json`, `materials.json`, `MATERIALS`): nine named entries in
   id order, `anchorFlag` added (ROOT, STONE, WOOD, BEDROCK; WOOD is an anchor as §9.1 says, its
   spans are kept for a carpenter species), and the moisture dig factors are per material
   (`moistureDigFactorDryQ8`, `…MoistQ8`, `…WetQ8`) in this file, not in `tuning.dig`. `sources`
   covers drainage and heat store (`x-sourced`) and, as optional entries, the dig and span rows.
3. **Tuning sections.** `soil`, `dig`, `collapse`, `water`, `climate`, `founding`, `tunnel`, with
   the C2 values. Moved or renamed: `entranceMinSpacingCm`, `moundHalfWidthCm`, the room rule
   (`roomMinWidthCount`, `roomMinCellsCount`) are in `soil`; `moundRadiusCm` in `dig`;
   `moistThresholdFraction` in `collapse`; `environmentPeriodTicks` (the 50-tick cadence) and
   `dailyDampingDepthCm` in `climate`; `foundingSealCellsCount` in `founding`; the tunnel key is
   `tunnelAntsPerCmWidthCount`; fractional Q8 gains are `humidityDepthGain`, `co2LoadGain`,
   `co2ExitGain` (unit `Gain`, Q8 per unit). Not in data: `collapseOnTriggerFraction` (the rule is
   deterministic, N7), `broodHumidityMaxQ8` (dropped, N1), the Q16 `depthCurveQ16` table (to be
   generated offline from `dailyDampingDepthCm`; the sim may not call `exp`), the optional split
   founding hazard and `pleometrosisAllowed`.
4. **Units.** New suffixes `PerGameHour`, `CmPerGameDay`, `CmPerGameHour`, `Q16` (diel class and
   the Q16 scale). The confidence code stays `Ln` (ADR-009's `sp` is not in the enum yet), and the
   pseudo bibliography key `design-m2-numbers` is generated next to `design-m1-numbers`.
5. **Scenario.** `soil` (bands with `materialWeights` over topsoil, clay, sand, loose; stones;
   roots; `groundwaterDepthCm`; `moistureBaseFraction`) and the `nest` keys `mode` (`prebuilt` or
   `founding`), `sectionWidthCm`, `sectionDepthCm`, `maxNestsCount`, `landingXCm`, `landingYCm`
   (founding), `anchorXCm`, `anchorYCm`, `sectionAxisBam`, `carve` and `entranceXCm` (prebuilt:
   rectangles carved to air at load, with a zone tag, and ground-row entrance cells). The four
   legacy chamber keys are now optional and all-or-none; an M2 nest has none of them and a legacy
   nest none of the M2 keys. `entrances` may be empty (an M2 nest registers its own). Events gain
   `rain` (`durationGameDays`, `intensityFraction`) and `vibration` (`nest`); both need a soil
   block. A founding colony starts with one queen and nothing else.
6. **Hashing.** A scenario with a `soil` block hashes the full tuning, the full species file and
   `materials`; every other scenario hashes the tuning without the seven M2 sections and the
   species without `foundingParams` and `ceilingSpanRatio`, so every legacy data hash and golden is
   unchanged (`canonical.ts`, `M2_TUNING_SECTIONS`, `M2_SPECIES_KEYS`).
7. **Scenarios.** `m2-founding`, `m2-nest`, `m2-rain-collapse` and `bench-20k-nest` are in
   `scenarios-nest.json`, exported as `NEST_SCENARIOS`. They are **not** in `ALL_SCENARIOS`: the
   app's scenario-table test and `fm budget` iterate it, and the sim cannot run them yet.
   `M2_DATA_FILES` and `dataFilesFor(id)` give a bundle that has them; `loadDefaultRuntime` and
   `dataHashFor` use it for these ids. `DataFiles` gains `materials`.
8. **Runtime** (`packages/sim/src/runtime`): `Runtime.materials` (`materials.ts`),
   `RuntimeTuning.nest` (`nest-tuning.ts`; diel hazards are Q32 per physiology visit, diel rates
   per climate update), `RuntimeSpecies.founding` and `ceilingSpanQ8`, `RuntimeScenario.nestM2`
   (section in cells, landing and anchor in pu, soil bands as cumulative Q16 thresholds, carve
   rectangles with `ZoneKind` tags), `EventKind.RAIN` 4 and `VIBRATION` 5 with optional
   `durationTicks`, `intensityQ8`, `nest`, and `NestMode`. For an M2 nest `RuntimeScenario.nest`
   (the legacy chamber) is null. `events.ts` does not handle kinds 4 and 5 yet (M2-G).

## Addendum 2026-12-09: M2-K kernel as built (`lane/m2-k`)

M2-K built the first part of the §15 row: entity layout 3, the soil grid, the `NestTable` rework
with the legacy carve, entrances and crossings per entrance, the swept cell test, the topology
commit hook, `StateSection` and SystemIds 22–25. Where the code differs from the text above:

1. **Entity layout 3** (`store.ts`, `layout-version.ts`). `nest` (column 39, u8, `NO_NEST` = 255) and
   `contactTick` (column 40, now hashed) are appended; `stepDt` stays the one scratch column.
   `ColumnStore.spawn` takes an optional `nest`; left at `NO_NEST` it is taken from the layer
   (`layer − 2` on a nest layer, else none), so eggs laid by a queen and every other existing spawn
   call need no edit, and eclosion keeps the slot's value. A founding queen is spawned on the surface
   with her nest row explicit. `size` is in 0.1 mm: the runtime still holds 0.05 mm (`size005Mm`,
   `runtime/` is M2-D's), and `sizeTenthMm()` converts half up where the sim writes the column
   (`newborn.ts`, `scenario.ts`). `SIM_ENTITY_LAYOUT_VERSION` is 3, equal to the protocol's
   `ENTITY_LAYOUT_VERSION`; the input-log header word changes 2 → 3 (ADR-004 addendum of the same
   date), no log or protocol version changes. The hash order of the columns is still the registry
   order (hashed, then scratch).
2. **Column placement** (performance design, owner declined splitting brood into a slot range).
   Columns carry an optional `hot` mark (the ones every per-tick walk reads: flags, kind, layer,
   position, heading, speed, task state, home vector, colony, `stepDt`). Placement puts the hot
   columns first and starts each column on its own cache set (a `k × 17` line skew inside a 4 KiB
   page): at capacity 65,536 every column otherwise starts on a 64 KiB multiple, so the 12–16
   streams of a walk all map to the same L1 and L2 sets. `ColumnInfo.offset` is the placed offset,
   `columns` stays in hash order, so hash, save and the snapshot are unaffected by the placement.
3. **Soil grid** (`soil.ts`). `SoilGrid(rows, maxW, maxD)` allocates both planes for every row at
   load (stride and rows rounded up to 64, 32 headroom rows). `beginSection` makes the allocation
   BEDROCK and the logical section AIR; `fillMaterial`, `generate` (bands, then stones, then
   roots), `carve` and `paintTag` fill it. Generator draws are
   `rand(seed, WORLDGEN, 0, row × 65,536 + k, j)` with `k` = `0x8000 + cy` and `j` = `cx` for the
   band cells, `0x9000 + s` (draws x, y, radius) for stones and `0xa000 + r` for roots; the offsets
   keep the soil draws off the founders' `ord` draws of the same system key. Stones are discs
   (radius in whole cells), roots wander ±1 column per row from the ground line. Dirty bits are one
   byte per 64 × 64 chunk, set by `setSoil` and `setMark` (and by the bulk fills).
4. **SOIL section** (tag 11, `HashTag.SOIL`, version 1): a leading word with the number of filled
   rows, then per row the row, W, D and the `soil` and `mark` bytes of the headroom and soil rows at
   the full allocated stride (the padding columns are constant, so this is the same state as the
   ADR's `columns 0..W−1`, and rows stay word-aligned for `bytes`).
5. **`NestTable`** keeps the M1 member names that other systems read. Hashed per row (NESTS tag 6,
   version 2, 25 words): layer, colony, `active`, `foundedTick`, `state`, section W and D, anchor,
   axis, `groundwaterY`, the four entrance slots, the four counters, midden and both stores.
   Derived and not hashed: `entrance` (main entrance), `widthPu`, `heightPu`, `portalX`, `portalY`
   and the zone rectangles. For a legacy nest these stay the chamber rectangle and the rectangle
   list, because the client's world-objects record (format 3 and 4) still draws a chamber; for an
   M2 nest `widthPu` and `heightPu` are the section in pu. The soil allocation decides how many
   rows exist: a scenario declares all of them at load, rows beyond `colonyCount` inactive
   (`maxNests` of an M2 scenario), so `count` equals the number of allocated rows, the bucket grids
   of every row exist, and founding in the tick allocates nothing. Spare rows have colony 0 until a
   founding queen activates one.
6. **Legacy carve** (§4.3) as written, with these details: zones are painted by cell centre, the
   first rectangle wins (the M1 grid rule, so the tags equal the M1 zones for whole-centimetre
   data); the portal is the centre of its ground-row cell (half a centimetre right of M1's cell
   edge), and an arriving ant lands `entranceRadiusCm` below it, or in the lowest air cell above
   that depth if the shaft is shorter; the section's left edge is the chamber's left edge.
7. **Query mapping** (§4.2). `zoneIndexOfKind` answers 0 or −1 (a tag exists or not). `zoneCentre`
   and `pointInZone` use the derived per-tag bounding box exactly as M1 used the rectangle. When
   the drawn cell does not carry the tag the kernel picks a tagged cell uniformly from the same
   32-bit word (an O(1) read of a derived list of the tag's cells in scan order): the up-to-seven
   retry draws of §4.2 need the caller's key, which the M1 call signature does not carry, and a
   scan to the first tagged cell cost 100 ms per tick on `bench-20k-nest` and would pile every
   ant onto one cell; M2-N may add the retry draws with the room query. `zoneCentre` is the box
   centre snapped to the nearest tagged cell, computed at the commit. `pointInChamber` uses the
   bounding box of the nest's air and, when the drawn cell is rock, an air cell picked uniformly
   from the same word (derived list of the air cells); rooms replace the box in M2-N. For a
   rectangular region draw 0 always hits, so M1 results are unchanged. The derived lists cost
   `maxW × maxD` cells of Int32 twice per row (about 0.4 MB per row at 512 × 200).
8. **Entrances** (§5). `MAX_ENTRANCES` is 64; rows gain `nest`, `cellX`, `flags` (`EntranceFlag`)
   and `moundGrains` (`entranceMound`); the WORLD section of a living scenario hashes the four new
   words per entrance (format 2 only; the toy section is unchanged). `crossToNest` and
   `crossToSurface` pick the open entrance nearest to the ant (ties: list order), return `false`
   when none is open, and `NestTable.surfacePoint` is the section axis map of §2 (cos and sin
   tables, integer rounding). A forager's `#crossHome` uses the ant's `nest` column.
9. **Swept movement** (§6.1), `NestTable.sweep`. Integer DDA over the cells of the segment (tie:
   x first). On a solid cell the ant stops at the edge of the last air cell, the heading reflects
   on the blocked axis, and the remaining motion along the other axis is swept again from there
   (at most three passes, so both axes reflect at a corner). A step inside one cell returns at
   once. An ant that starts in rock (buried) may leave it. Out-of-section cells and the headroom
   rows are solid. This replaces `clampToChamber`; the surface edge clamp is unchanged.
10. **Topology commit.** `SoilGrid` flags a row on every plane write; `commitTopology` runs the
    registered consumers per flagged row in ascending order, and the kernel's own consumer rebuilds
    the derived tag boxes and the air box. A `SystemId.SOIL` system runs the commit last in the
    `intents` and `interactions` phases (`LIVING_PHASE_ORDER` lists it); M2-N adds rooms, fields
    and climate as consumers, M2-G changes planes in those two phases. `restoreDerived` runs one
    full commit per filled row after a load. Tests: derived tag data equals a brute-force rebuild
    after random plane edits, and at random ticks of a running scenario.
11. **`StateSection`** (`sim.ts`, ADR-007 §2.1). `WordSink` and `WordSource` are the interfaces,
    `StateSection` adds `version` and `read` to a section whose `write` takes any sink (the
    `StateHasher` is one); it is assignable to `HashSection`, so `registerHashSection` takes both,
    and `Sim.stateSections()` lists those that save. Implemented here with `read`: HEADER (checks
    seed, layout and data hash), ENTITIES (`ColumnStore.restoreBookkeeping` rebuilds the free
    bitset), WORLD, COLONY of toy scenarios, NESTS and SOIL. The other sections keep `write` only
    until their owners add `read` (conflict note 7).
12. **M2 scenarios load.** `createScenarioSim` accepts `NEST_SCENARIOS`. A prebuilt M2 nest
    (`m2-rain-collapse`, `bench-20k-nest`) is generated from its soil block, carved, given its
    entrance cells and `groundwaterY`; a founding scenario (`m2-founding`, `m2-nest`) declares an
    inactive row without planes and spawns its queen on the surface at the landing point with
    `nest` 0. Both step. There is no digging, rain, founding or room logic yet (M2-G, M2-F, M2-N).
13. **SystemIds** 22 DIG, 23 SOIL, 24 FOUND, 25 DISEASE are fixed in `rng.ts`.

Not done in M2-K and left to the lanes named in §15: `NestTable` has no mound placement, sealing
or blueprint code (M2-G); the `contactTick`-style hashing of any later column is theirs; the
nest-layer tunnel slowdown and field steering are M2-N's.

### M2-K measurements (2026-12-09)

- **Hashes** (one re-pin, layout and the legacy carve only): trail-toy seed 7, 3000 ticks
  `83a14c0e207e2761` → `cfcf824cd9eee1f0`; war-duel seed 7, 6000 ticks `f7beaaa297ace49c` →
  `e7cb84d54d7172a1`; m1-colony seed 3, 3000 ticks `177af6b52a35b9dc` → `f04fd50efbf24d3e`.
  The toy runs did not change behaviour: `golden-layout.test.ts` recomputes the layout-1 hash of
  the final state without the layout 2 and 3 columns and still gets `18cf6edf3f9d4ff2`. The
  m1-colony change is the carve (portal at the cell centre, swept walls instead of the clamp).
- **M1 bands on the carved section** (`fm colony m1-colony --seeds 20 --days 40 --gate`): B1 7.08,
  B2 18.18, B3 3.33, B4 0.389, B5 0.286, B6 1.25, B7e/l/p 0.348/0.401/0.252, B8 2.33, B10 1647
  workers: every band passes, 20/20 seeds in the wide band except B4 (18/20). The three cut
  scenarios (8 seeds, 32 days, `--gate`) pass S1, S3a, S3b, S4, P1, P2a, P2b, P3, P4a and Q1 to Q4.
  `test:emergence` (20 seeds, with no-trail controls) and `test:war` (10 seeds) pass; both golden
  logs replay.
- **Tick cost**, `bench-20k-living` at 20,000 ants, three paired alternations against main on an
  idle machine (load 0.8 to 1.3, Node 26): median 10.985 ms on main, 10.988 ms here (phase means:
  movement +0.07 ms from the swept test, decision +0.04 ms; the rest within 0.03 ms). Column
  placement alone (skew and hot first against registry order and 8-byte alignment) measured
  10.99 against 11.14 ms in four alternations, so it is kept. `bench-20k-nest` (`fm bench
  bench-20k-nest --ants 20000`): 10.80 ms median of three (10.55 to 10.89) against 10.94 for the
  same code on `bench-20k-living` in the same session, inside the §13 budget of +1.0 ms. A first
  version of `pointInChamber` that scanned to the next air cell took 100 ms per tick there;
  the derived air and tag lists replaced it.

### M2-H addendum: disease (2026-12-09)

Implemented as `packages/sim/src/disease.ts` over docs/design/m2-nest-numbers.md section 7. Where
the code differs from, or fills in, the text above:

1. **State is two columns, no section.** `infection` (ADR-003 column 30): bits 0-1 healthy, exposed
   or infected, bit 2 the route (contact), bit 3 the fatal draw. `deathTick` of a living ant holds
   the tick its current state began (it is 0 for a living ant otherwise and `becomeCorpse`
   overwrites it). Both are hashed with the store and saved with it, so no `StateSection` was
   needed. `becomeCorpse` now clears `infection` (a corpse's age, not a state, makes it
   infectious). The room source counts are derived and rebuilt every physiology period; the
   `counters` (exposures by route, infections, recoveries, groomings) are diagnostics for tests
   and bands: not state, not saved. Disease deaths are counted by `DeathCounters` (cause 8).
2. **Where it runs.** `ScenarioSimOptions.disease` defaults to on in M2 scenarios (a `soil` block)
   and off in every other scenario: `m1-colony`, `trail-toy` and the war scenarios do not
   register the system, so their hashes and the ADR-008 section k bands are untouched. The
   `disease` tuning section is in `M2_TUNING_SECTIONS`, so only M2 scenarios hash it.
   `LIVING_PHASE_ORDER.physiology` starts with `DISEASE` (it rebuilds the source counts first).
3. **Hooks, no change to M2-N files.** The per-ant step rides the physiology visit through
   `PhysiologySystem.visitHook` (one call after ageing and the outside hazard). Contacts are the
   existing trophallaxis exchanges: `living.trophallaxis.onExchange` is set to
   `DiseaseSystem.onContact` in `scenario.ts` (the hook was documented "null in a game"; it is
   now the disease contact in M2 scenarios and tests that set it replace it). `trophallaxis.ts`,
   `ants.ts` and the task files are unchanged. A contact exists only where food moves, so a nest
   without hungry ants and fed ants has no contact spread.
4. **Rooms.** Rooms do not exist yet (M2-N). "In a room with a corpse" is `DiseaseSystem.roomOf`,
   one replaceable function: the tag of the air cell under the point (`NestTable.zoneAt`), a
   tagged non-general cell being a room, key `nest * 16 + tag`. A corpse in a tunnel (tag 0), on
   the surface (the midden) or carried is not a source. M2-N or M2-G swap the function for
   `rooms.ts` rooms; nothing else changes. An ant is exposed by the corpses of its own room only.
5. **Waste** has no entities yet, so the only source is corpses, as in the numbers file 7.1.
6. **Brood** is not modelled: only workers and queens carry the state. `nurseBroodGroomClearFraction`
   is in the data and converted (`nurseBroodGroomClearQ32`) but unused until brood exposure
   exists; a nurse call site would be in `nurse.ts` (M2-N's file).
7. **Units.** `...RealDays` keys are life-history durations (`lifeHistoryTicksOf`: 2, 1 and 3 real
   days are 1,105, 552 and 1,657 ticks at the default year) and `...PerRealDay` keys life-history
   rates (`lifeHistoryRateQ32`, per tick; the room exposure is 3.62e-4 per corpse per 10-tick
   visit). `loadTuning` takes the time basis for them (`loadRuntime` passes it).

## Addendum 2026-12-09: M2-N navigation and rooms as built (`lane/m2-n`)

M2-N built the §15 row: rooms, the distance fields, climate with the preferred rooms, tunnel
congestion, and the steering call sites. Where the code differs from the text above:

1. **One consumer.** `NestNavigation` (`flowfield.ts`) is the single topology-commit consumer of
   M2-N, registered after the kernel's own (so `NestTable.airCells` and the tag lists are fresh).
   It owns `RoomMap` (`rooms.ts`), `FlowFields` and `NestClimate` (`climate.ts`) and runs them in
   the order the data needs: rooms; the air-and-seed scan with its diff; the EXIT field; the room
   EXIT distances and the climate (they read EXIT); the effective seeds; the other seven fields.
   `Colony.nav` (null in toy scenarios) hands it to the tests and to `AntSystem`, `NurseTask`,
   `UndertakerTask` and `IdleTask` as `nav`. The environment cadence (§10.2) runs in the
   intents-phase `SOIL` system, after the commit, every `environmentPeriodTicks` staggered by row
   (`nav.environment(row)`); it only reads hashed state, so its phase does not matter for
   determinism. Nothing M2-N adds is hashed or saved, so there is no new `StateSection`; after a
   load `soil.restoreDerived()` rebuilds it. (A row that is filled before a load and empty after
   it is not committed by `restoreDerived`; M2-S's `clearSections` does not flag it. Harmless
   today, because empty rows hold nothing that an ant reads.)
2. **Rooms** (§10.1) as written. `RoomMap` also keeps the air list of the row (scan order) and the
   previous one, which the commit uses for its diffs and which makes every pass cost the air
   cells, not the 102,400 cells of the largest plane. Per room: cells, box, centroid, tag counts
   (dominant tag), `depthCm` (mean cell centre depth, half up), EXIT distance (minimum over its
   cells), and its cells in scan order for O(1) draws (`pointInRoom`: the box formula, else a
   uniform cell of the room, as the kernel's `pointInZone`). Tunnel capacity per cell is
   `tunnelAntsPerCmWidth` × 2 when the air cell has an air neighbour on both axes, else × 1
   (the "1 or 2 cells" of §6.1).
3. **Fields** (§6.2). u16, planes indexed like the soil planes, eight per row, allocated at load for
   every row. Costs 2 and 3, no corner cutting; sums clamp to 65,534 (a saturated cell stays
   reachable), 65,535 is unreachable. The engine is a FIFO label-correcting queue (one circular
   `Int32Array` of `maxW × maxD + 1` and an in-queue byte plane), not a bucket queue: it converges
   to the exact fixpoint from any start, which is what both recompute and relaxation need. Per
   commit: closed cells, or a seed removed, recompute the affected field (all of them for a closed
   cell); opened cells and added seeds relax. Relaxation also re-offers every reachable neighbour
   of an opened cell, because an opened cell un-blocks the *diagonal* between two of its
   neighbours (the corner rule): a first version missed this and the random-section test found it.
   More than 2,048 changed cells in one commit fall back to a recompute. Seeds as §6.2 with these
   precisions: EXIT is the air cell of every open entrance (a sealed or filled one is not a seed;
   a flag change without a plane change needs `nav.commit(row)`, which M2-G's sealing does
   anyway through its FILL cells); DIG is air next to a DIG_MARK solid cell (N, W, E, S) or on a
   FILL_MARK cell; **BROOD and PUPA seed the BROOD-tagged and PUPA-tagged cells of the preferred
   room, not its whole floor**, so that a room shared by several tags (the legacy chamber) still
   has a gradient target; tagged cells in tunnels are seeds of STORE, QUEEN, ENTRY and SPARE but
   not of the preferred-room fields. Fallbacks as written; QUEEN without a tag goes to the room
   with the smallest EXIT distance (lowest id on a tie; the lowest room when none is reachable),
   or to the EXIT seeds when the nest has no room. `reachable`/`canSee` for targets found through
   the spatial hash: the same room, or air along the segment sampled every quarter cell.
4. **Climate** (§10.2) as written with the data names of the 2026-12-03 addendum. `Tsurf` is
   `m1TemperatureC`; the moisture class is dry or moist from the soil block (legacy nests: moist)
   and `ClimateOptions.moistureClass` is the hook for M2-G's rain (wet). The stone bonus is ×1
   (the stone `heatStoreRatio` factor of the design file is 1 for STONE). A room is flooded when
   more than half of its cells have the WET bit or lie at or below `groundwaterY` (a row with
   `groundwaterY` ≤ 0 has no groundwater, which is the legacy value). Preferred BROOD: eligible
   BROOD rooms (not flooded) with humidity at least `broodHumidityMinQ8` first, then eligible
   ones, closest to `broodOptimumC`, ties lowest id. Preferred PUPA: the warmest eligible PUPA
   room, ties the driest; `preferredPupa()` falls back to the BROOD room, while the PUPA field
   follows BROOD through its own fallback. The CO2 slowdown of speed is not applied: it is M2-C's
   (this file only computes `co2Q8` and the room flags; `RoomFlag.UNSTABLE` is M2-G's).
5. **`depthCurveQ16`** is generated by `gen-tables.ts` (BigInt fixed point, as the other tables) into
   `generated/tables.ts` as `DEPTH_CURVE_Q16` (`Uint32Array`, 201 entries by whole cm: 65,536
   does not fit a u16) with its hash in `TABLE_HASHES`. The damping depth is the constant 12 cm in the
   generator; a test pins it to `tuning.climate.dailyDampingDepthCm`.
6. **Steering.** `NestNavigation.steer(row, field, x, y, tx, ty, out)` writes the vector the call
   site then gives to `NestWalker.steer` (same noise and draws as M1): straight at the target when
   ant and target cell are in the same room, else toward the centre of the lowest-cost neighbour
   cell of `field` (ties N, E, S, W, NE, SE, SW, NW; diagonals only past air corners), and straight
   at the target when the ant is in rock or outside the section, the field is unreachable or 0
   there, or no neighbour improves. `NestWalker.steerTo` (new, `nest-walk.ts`) does the cadence
   check first so a skipped tick costs nothing. Call sites: nurse FETCH and RETURN_PORTION (STORE),
   SEEK waypoint (BROOD), GO to the queen (QUEEN; she may be in another room), GO to a larva only
   when `reachable`; undertaker CARRY (EXIT), SEEK and corpse search with `reachable`; idle FEED
   (STORE); forager LEAVE (EXIT, the home vector as target) and UNLOAD (STORE). The undertaker's
   SEEK picks, in a nest with more than one room, a point in its own room, and one draw in eight a
   point of a BROOD, STORE, QUEEN or ENTRY zone reached along that field, so every room is
   cleaned; in a one-room nest it is M1's `pointInChamber` draw. An undertaker in a tunnel heads
   for the QUEEN field until it is in a room. **A legacy chamber is one room, so every steering
   vector, every draw and so every hash of a legacy scenario is unchanged** (tests below).
7. **Tunnel congestion** (§6.1). In `AntSystem`'s movement, a nest-layer mover whose cell has a
   tunnel capacity `c` > 0 is slowed by `crowdSpeedQ8` when its 4 cm bucket holds more than `c`
   ants. Rooms keep `nestCrowdSlowdown` false. One u8 plane read per nest mover.
8. **Files outside the §15 row that this lane touched:** `scenario.ts` (builds `NestNavigation`,
   passes `nav` to the tasks, the environment cadence in the intents-phase system, `Colony.nav`),
   `nest-walk.ts` (`steerTo`), `tools/src/gen-tables.ts` with its test, and the option types of
   `AntSystem`, `NurseTask`, `UndertakerTask` and `IdleTask`. M2-G rebases on these.

Tests: `rooms.test.ts` (rule, ids, 64 rooms, capacities, random sections against an independent
flood fill), `flowfield.test.ts` (random sections against an independent Bellman-Ford reference
for every plain field, relaxation equals recompute with the relaxation path asserted, closes and
sealing, saturation on a 50,000-cell serpentine, fallbacks), `climate.test.ts`,
`nav-steer.test.ts` (steering rules, a nurse crosses a two-room nest by a tunnel, never in
rock), `nav-derived.test.ts` (rooms, fields and climate of a running scenario after random plane
edits equal a fresh system; the commit allocates no buffers).

### M2-N measurements (2026-12-09)

- **Hashes: none changed.** trail-toy seed 7 3000 ticks `cfcf824cd9eee1f0`, war-duel seed 7 6000
  ticks `e7cb84d54d7172a1`, m1-colony seed 3 3000 ticks `f04fd50efbf24d3e` and the m2-nest golden save
  are the values of M2-K/M2-S, because a legacy chamber is one room and the steering vectors and draws
  are unchanged. `pnpm golden:update` was not run. Golden e2e (`@golden`) passes on chromium, firefox
  and webkit.
- **Bands** (`fm colony m1-colony --seeds 20 --days 40 --gate`): identical to M2-K (B3 3.33, B4 0.389
  at 18/20, B5 0.286, B6 1.25, B7e/l/p 0.348/0.401/0.252, B8 2.33, B10 1647); the three cut scenarios
  (8 seeds, 32 days) pass; `test:emergence`, `test:war` and both golden replays pass.
- **Tick cost**, paired alternations against the M2-K base `c77a80e` on an idle-ish machine
  (load 1.1 to 2.0, Node 22): `bench-20k-living` 11.20/11.33/11.13 ms on base against
  11.48/11.21/11.35 ms here; `bench-20k-nest` 10.90/11.01 against 11.05/11.11 ms, so +0.1 ms and
  inside the §13 budget. Two findings on the way: (a) a `uint32` draw passed as a function argument is
  boxed (the undertaker waypoint allocated about 1 KB per tick and failed the M2-H zero-alloc probe, and
  cost about 1.4 ms); `randCell` is read inside the callee; (b) `bench-20k-nest` as M2-D authored it
  has its twelve rooms disconnected from its tunnels (a rock row separates them), so 16,000 foragers
  stay in LEAVE with an unreachable EXIT field; the early exit of `steer` keeps that cheap, but M2-E
  should connect the rooms. In a nest with several rooms the LEAVE and UNLOAD steering runs every
  `walkerSteerCadenceTicks`-th tick (a one-room nest keeps per-tick steering).
- **Commit cost** on `bench-20k-nest` (27,000 air cells, 512 x 200 section; machine load 3 to 6, so
  upper bounds): rooms 2.6 ms, a commit with nothing to do 4.9 ms, 8 fields recomputed in 3.4 ms
  (§13 target 5 ms), a commit that closes a cell 10 ms in all (including the kernel's `rebuildDerived`,
  1.7 ms). Commits happen only when planes change, none in the benches. M2-G can cut the cost by
  giving `SoilGrid` a changed-cell rectangle: every pass here walks the air list.
- **For M2-H and M2-G.** `NestNavigation.rooms.roomAt(row, cx, cy)` is the room id; M2-H's `roomOf`
  stays on tags (its key space is `nest * 16 + tag`; the room ids go to 64), swap it when disease
  moves to rooms. A proximity-contact hook exists: `AntSystem`'s movement already reads the 4 cm bucket
  count for tunnel congestion, so a contact event per crowded bucket (or the nurse and undertaker
  `reachable` checks) could feed grooming without trophallaxis; not implemented here.

## Addendum 2026-12-10: M2-G digging, collapse and flooding as built (`lane/m2-g`)

M2-G built the §15 row on top of M2-N: `dig.ts`, `collapse.ts`, `water.ts`, the events `rain` and
`vibration`, the `blueprint` intent (validate, log kind 7, apply), the DIG lane of the allocation.
All of it runs in scenarios with a `soil` block only (`soil-systems.ts` installs it from
`installLivingSystems`), so no legacy scenario changed. Where the code differs from, or fills in,
the text above:

1. **Events** (`events.ts`). `rain` sets the `RainState` (`water.ts`: active, start, end, intensity
   Q8): a second rain while it rains extends the end and keeps the larger intensity. The collapse
   trigger runs at the start and at `start + k × rainCollapseCheckTicks`. `vibration` calls the
   trigger of its nest with the vibration span ratio. The `else` branch of M2-D is now an explicit
   `ADD_PILE` case. The rain state is hashed (four words in EVENTS, section version 2) only when the
   scenario has a soil block, so the legacy EVENTS section is the one word it was.
2. **Moisture class** (`SoilMoisture`, `water.ts`) is wet for a WET cell, a cell at or below the
   groundwater level, a cell within `rainWetDepthCm` of the ground while it rains, and a cell whose
   air neighbour below is within that path length (EXIT cost 2 per cell) of an open entrance;
   else the base class from the soil block.
3. **Collapse** (`collapse.ts`) as §9.1 with these precisions: a ceiling cell must be a diggable
   non-anchor solid with grains; the run's span is the smallest span of its cells at their own
   moisture class, times the species ratio (`ceilingSpanQ8`); cells with `2 (k + 1) > S` and
   `2 (L - k) > S` fall (the middle `L - S` cells and the half-span rule of the text agree for the
   numbers file); ceiling rows start at row 0 (a chamber at depth 0 has the headroom above it and
   never falls). A fallen cell becomes AIR with mark 0 and lands, with its grains, as one LOOSE cell
   in the lowest air cell of its column; the landing cell's tag and marks are cleared. After the
   pass, everything alive on that layer whose cell is solid is buried (`die` with BURIED; a carrier's
   grain goes to the mound first) and corpses are removed. Entrance flags follow the ground-row cell
   (`syncEntranceFlags`: air = OPEN, solid = SEALED). `RoomFlag.UNSTABLE` is **not** set: the room
   flags live in `climate.ts` (M2-N) without a setter. Counters `collapses` and `cellsCollapsed` of the
   NESTS section are written.
4. **Water** (`water.ts`) on the environment cadence (called by the intents-phase `SOIL` system just
   before `nav.environment`): groundwater rises toward `base - rainGroundwaterRiseCm × intensity` at
   `groundwaterRisePuPerUpdate` and falls back at the mean drainage of the permeable cells between
   the level and the base (zero-drainage cells excluded, as the numbers file asks). Perched water is a
   **pure function of the rain state**: `pondLevelRows(tick)` rises at `clayPondRowsPerGameHour` while
   it rains and falls at the clay drainage after, so it needs no extra state; in the rain window and
   one update past it, one pass over the air list sets the WET bit on exactly the lowest
   `pondLevelRows` rows of every room that an open entrance reaches and whose floor is more than
   half clay, and clears it elsewhere. Drowning: a system in the physiology phase visits each living
   worker, queen and brood item once per physiology period (the physiology scan, `due`) and kills
   it with the data hazard (cause DROWNING) when its cell has WET or lies at or below the groundwater
   level; it returns at once when no nest can flood (groundwater below the section, no rain window).
5. **Blueprint** (`DigSystem.applyBlueprint`). Generic bounds are `blueprintBoundsError` (protocol,
   already at log version 5, so **no version bump and no ADR-004 addendum**: the sim reader and
   writer for kind 7 are new, the codec was P2's). Scenario bounds are checked where it applies: the
   nest row must be active and owned by colony 0 (the player) and the rectangle inside the section;
   otherwise the intent is ignored (still logged, so a replay agrees). MARK_DIG marks diggable solid
   cells with the tag; UNMARK clears DIG and FILL on air and everything but WET on solid cells; TAG
   and TAG_ROOM set the tag on air cells (TAG_ROOM over the room cells of `rooms.ts`, a tunnel cell
   alone); SEAL marks the entrance cell and the cell below.
6. **DIG task** (`dig.ts`, `DigState`: TO_FACE 0, EXCAVATE 1, CARRY_OUT 2, DUMP 3, RETURN 4, plus
   FILL 5). Dig time is `grainDigTicks × digFactorQ8[material × 3 + moisture] / sizeRateQ8` with the
   size rate `size / refSize` clamped to the data ratios (exponent 1; `digSizeExponentRatio` is not
   used). The grain load is `carriedType` 6 with `carriedAmount` 0 (the death path counts a carried
   amount as lost food). The dump point is a draw in a square of side `2 × moundRadius` around the
   entrance. A carrier with no open entrance, or whose part of the nest has no way out (EXIT field
   unreachable), **stashes the grain on the nearest entrance's `moundGrains`** instead of holding it
   in TO_FACE: holding would stop the nanitics from opening a seal from inside. Fills take eight
   grains at once (a cell with grains is solid, so a cell cannot be filled grain by grain under the
   filler's feet): the load, then the accumulator, then mound cells taken apart; the filler steps
   to a free neighbour first and anything else in the cell is buried. A digger that reaches no face
   for 100 ticks gives the task up (the nest of m2-rain-collapse has three separate shafts).
   Row-0 cells opened from below become entrances (at most 4, at least `entranceMinSpacingCells`
   apart) or get FILL_MARK; reopening a sealed entrance sets OPEN again. `DigSystem.release` returns a
   carried grain to the mound: it runs for every death (it wraps `death.die` by property) and when a
   digger leaves the task.
7. **Mound** (§7.2): the repose rule is `h ≤ min(neighbour heights)` over the non-crater neighbours,
   columns in the order distance, left first; the entrance column and its neighbours stay open. The
   mound grows as rings of height 1, then 2; a full headroom keeps the grains in `moundGrains`.
8. **Stimulus and allocation** (`allocation.ts`, DIG lane only): `255 × min(1, faces / ((engaged + 1) ×
   cellsPerDigger))`, faces from the face count the topology commit derives (`DigSystem`: DIG_MARK
   solid cells beside air plus FILL air cells; not state). The 16th window sum `A_DIGGERS` is hashed
   and saved only with a soil block (`AllocationState(withDig)`), so the ALLOC section of every legacy
   scenario is unchanged. A DIG worker in TO_FACE with an empty load is evaluable (it quits when the
   stimulus is under its threshold). The DIG age bias is the forager bias at `digForagerBiasFraction`.
9. **Colony marking** (§7.3, `DigSystem.run` in the colony phase, every window): see the section
   text; the player's marks are told from the colony's by mark bit 3 (`MARK_AUTO`, the bit §3.2
   reserved), which a dug cell loses. The most crowded room gets the boundary cells, bottom row first,
   with `autoMarkCellsPerWindow` a window; the span check uses the **moist** value as §7.3 says
   (risk 5 asks for the wet one: topsoil rooms wider than 4 cells then collapse in the rain; the
   scenario `m2-nest` has six rains a year, bands F7–F10 will show it). A missing BROOD or STORE
   room is created as a `autoRoomBlock` block below the QUEEN room (then right, then left) joined by
   a one-cell tunnel of `autoTunnelCm`. `nestAreaPerEntityCm2` is not in the runtime tuning (M2-D's
   files): `dig.ts` reads it from `@formicarium/data` once at construction.
10. **Files outside the §15 row that this lane touched:** `scenario.ts` (rain state and hash section,
    `withDig`, the intent handler and the call to `installSoilSystems`, the water step before the
    climate), `soil-systems.ts` (new, the installer), `collapse.ts`'s `syncEntranceFlags`,
    `packages/data/src/scenarios-nest.json` (`bench-20k-nest`, see below), `packages/tools`
    (`zero-alloc.test.ts`, `save-continue.test.ts`).
11. **Aggregates words 448–470** are not written by anything yet (no lane owns them in §15 between
    M2-G and M2-E); the sim state they would show (counters in NESTS, rain state, face counts,
    `mound` accumulators) is there.

Tests: `collapse.test.ts` (span rule per moisture class and material, anchors, debris, burial,
the rain test of §9.1 on `m2-rain-collapse`), `water.test.ts` (groundwater up and down, clay pond
rows, drowning of adults and brood), `events-rain.test.ts`, `dig.test.ts` (blueprint ops, a marked
chamber dug with the soil-conservation invariant at every 250 ticks and a mound beside the entrance,
seal and reopen, stimulus, colony marking, face count against a brute-force count),
`input-log-blueprint.test.ts`, the zero-allocation probe of a digging `bench-20k-nest`
(`zero-alloc.test.ts`) and a save-continue variant with a dig, a seal and an unmark.

### M2-G measurements (2026-12-10)

- **Hashes: no legacy hash moved.** trail-toy seed 7 3000 ticks `cfcf824cd9eee1f0`, war-duel seed 7
  6000 ticks `e7cb84d54d7172a1`, m1-colony seed 3 3000 ticks `f04fd50efbf24d3e` (the golden replays,
  `golden-layout`, `war-golden` and the save-continue tests of those scenarios pass untouched). The
  golden save `m2-nest.fmsave` was re-pinned once (the rain words of EVENTS and the digger sum of
  ALLOC are new hashed state): tick 1200 `6504fdb3d2d4b543` -> `e83b571efb010229`, continued 600
  ticks `e66e5f547406e898` -> `0708aee0de72672a`.
- **`bench-20k-nest` data.** Its twelve rooms were cut off from the tunnels by one rock row. Twelve
  one-cell connectors (below each room, to the tunnel row 1 cm under it) join them, so the EXIT field
  now reaches every room and the foragers really leave. Tick cost, `fm bench ... --ants 20000`, three
  alternations on an idle machine (load 0.9 to 1.4, Node 22.22), median of three, mean ms:
  `bench-20k-living` 11.18 on main, 11.36 here; `bench-20k-nest` 11.13 on main (rooms cut off), 12.36
  here (rooms joined). The same lane code on the old nest data gives 11.06 against 11.19 on main, so the
  M2-G systems themselves cost nothing measurable (rain, water and dig return at once when idle; the
  colony-window check is a census read), and the +1.0 ms of nest over living is the foraging that the
  joined rooms now allow (interactions +0.6 ms, decision, physiology). That is the §13 budget
  (`nest <= living + 1 ms`) to the decimal; the absolute gate is not met on this host by either
  scenario (X1 is an M1 tail item, the idle-machine measurement is open).
- **Commit cost** on `bench-20k-nest` (27,000 air cells, 512 x 200, load 1.0): the commit of a row
  after one cell opened 3.8 ms median, one that closes a cell 4.5 ms, a commit with only a flag
  3.6 ms (first call 40 ms, the code compiling). That is inside the 5 ms budget, so the changed-cell
  rectangle that M2-N suggested was not built. A digging bench (264 cells marked, 20,000 ants, 1,500
  ticks) opened 3 cells: mean tick 11.14 ms, p99 18.0 ms, max 26.7 ms; the diggers are slow because
  the way to the entrance is 100 cm through crowded tunnels.
- **Zero allocation:** the probe of `zero-alloc.test.ts` over a digging `bench-20k-nest` (cells were dug during the run) allocates at the level of the
  idle nest (median under 300 bytes a tick). The soil commit allocation test of M2-N still passes.

## Addendum 2026-12-10: M2-BAL1, colony marking at the rain-wet span and proximity allogrooming (`lane/m2-bal1`)

Implements revision §14 of docs/design/m2-nest-numbers.md (game designer, 2026-12-10). Two rules
change; both are decided there, this records how the code does them.

1. **Colony marking plans with the rain-wet span (resolves §7.3 against risk 5).** The text of §7.3
   said the colony checks a ceiling run against the *moist* span; risk 5 said "the span check at
   the wet value". M2-G built the moist value and flagged the conflict. The designer settled it in
   §14.1: risk 5 is the intended rule. `dig.ts` now plans each ceiling cell at the class it would
   have in a rain of intensity 1, whatever the weather (`#planned`): WET within `rainWetDepthCm` of
   the ground; within the rain path length of an open entrance (the metric of `SoilMoisture`: EXIT
   field cost of the air cell below at most 2 per wet cell; a cell that is not open yet takes its
   cheapest open neighbour plus one step, since a solid cell has no EXIT cost); at or below
   `groundwaterDepthCm - rainGroundwaterRiseCm` (never above row 1); else the base class of the soil
   block. The span of a run is the smallest planned-class span of its ceiling cells times the species
   `ceilingSpanRatio` (the old code left the ratio out; it is 1.0 for *L. niger*). A cell is skipped
   if marking it would lengthen a planned run past that span. The missing-kind block keeps its
   place and is narrowed to the planned span when its ceiling would be rain-wet (6 x 4 becomes
   4 x 4 in topsoil; on the left of the queen room it keeps its edge at the tunnel). Player DIG_MARK
   and blueprints are not checked, so a player's wide shallow room still falls in rain. No new
   tuning key. Consequence: the colony never digs a room that its own next rain buries; F12 (BURIED
   deaths from colony rooms) is 0 by construction. The existing test of the missing-kind block now
   expects 16 cells (the room minimum) where a block lies under the wet layer.
2. **Proximity allogrooming (`disease.ts`).** New key `tuning.disease.allogroomContactsPerRealDay`
   (8; validator 0 to 20; 0 turns the rule off; `PerRealDay`, a life-history rate converted like
   `selfGroomClearPerRealDay`, 0.1448 per 10-tick visit at the default year; runtime
   `allogroomContactsPerTickQ32`). On the physiology visit of an EXPOSED worker or queen, after the
   self-grooming draw fails and before the carry check: only on a nest layer and only when its own
   4 cm `LayeredSpatialHash` bucket holds at least one other entry. Stream `ALLO` decides a contact
   (probability rate x period, at most one per visit); stream `PARTNER` picks k = floor(u x (n - 1))
   over the bucket's sorted range skipping the ant itself; then the existing contact rule runs
   (`#contact`: spores to a healthy partner at `contactTransmissionFraction`, the exposed ant groomed
   clean at `groomingClearFraction`; a partner that is not healthy makes it a no-op). The contact
   draws of this route use their own streams (`ALLO_CONTACT`, `ALLO_GROOM`), so a trophallaxis
   contact of the same ant in the same tick does not reuse their numbers; `#contact` now takes the
   tick of the visit instead of the clock. `LayeredSpatialHash.bucketAt(layer, x, y)` is new (a
   scalar bucket lookup, no allocation); `DiseaseOptions.hash` carries the hash. Diagnostic counter
   `allogroomContacts` (not state, not saved). No new hashed state and no protocol change. The
   `disease` section is hashed by M2 scenarios, so the m2-nest golden save moved.
3. **Disease bands.** D3 is now the grooming pulse (§14.2) and D3b the old corpse-room ratio,
   report-only: `fm disease-bands [--seeds N] [--gate]` (`packages/tools/src/disease-bands.ts`, CI
   job `disease-bands`). 20 seeds, cohort 20, deaths to tick 4,200: see the measurements below.

Measurements (2026-12-10, load 1.5 to 2.9, `fm disease-bands --seeds 20`, about 55 s):

- **D3 passes.** Deaths of the 20 exposed per seed, arm A (default): total 25 of 400 ants, 0.06 per
  ant (band 0.04 to 0.18); arm B (grooming 0): 154 of 400, 0.39 per ant (band 0.28 to 0.45; the
  analytic 0.36); pooled B/A 6.2 (gate 2.0); B > A in 20 of 20 seeds (gate 16). Arm A sits below the
  designer's 0.10 because the pulse cohort is mostly in company, but inside the band.
- **D3b (report only), 5 seeds.** A 3 5 6 5 13 deaths, B 71 47 56 45 48, B/A 8.3: well above the
  expected 1.5 to 3. Arm A has few deaths with 10 corpses and no undertakers; arm B shows the
  effect of grooming on a sustained source more strongly than §14.2 predicted. Report only, no gate.
- **Unit tests of §14.2.** 2,000 exposed ants with a healthy partner, self-grooming off, the
  partner held healthy: 0.77 to 0.83 cleared within the carry (the analytic 0.80). With the partner
  allowed to catch the spores the same test gives about 0.71: a spore-bearing partner makes later
  contacts no-ops, so the 0.80 of §14.2 is the all-healthy case.
- **Hashes.** No legacy hash moved (trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`,
  m1-colony seed 3 3000 ticks `f04fd50efbf24d3e`). The golden save `m2-nest.fmsave` was re-pinned
  (the `disease` section gained a key): tick 1200 `e83b571efb010229` -> `4c0a9122604d9df2`,
  continued 600 ticks `0708aee0de72672a` -> `aefff4f169a5f60f`. A rate-0 disease run keeps the
  hash of the trophallaxis-only model (pinned in `disease.test.ts`).

## Addendum 2026-12-10: M2-F founding as built (`lane/m2-f`)

M2-F built the §15 row: `founding.ts` (queen states, `nestSite`, row activation, shaft, chamber and
seal, claustral feeding, nanitics, the opening rule, the hazard, the run end), the founding branches
of `queen.ts` and `brood.ts`, the `nestSite` case of `validate-intent.ts` and its FLG1 record in the
sim's log reader and writer, and `fm founding`. Everything runs only in a scenario that starts with a
founding queen (`m2-founding`, `m2-nest`), so no legacy hash moved. Where the code differs from, or
fills in, the text above:

1. **Section 8 as written, with this order of events.** `FoundingSystem` (`SystemId.FOUND`, physiology
   phase, registered last) keeps one `FoundingLedger` per colony (hash section 12, 24 words per colony,
   `StateSection` with `read`). LANDED waits `foundingPickTimeoutS` from tick 0. A `nestSite` intent
   (valid for the player colony in LANDED or WALKING, inside the world and at least
   `entranceMinSpacingCm` from every entrance; else ignored and still logged) sets the site and starts
   WALKING at `queenWalkSpeedCmS` (38 pu a tick). DIGGING starts at the site, or where she landed after
   the timeout. Nest row `c` is the row of colony `c` (declared inactive at load by M2-K): the section is
   generated (§3.3), **the shaft column is the middle column of the section, else the nearest one whose
   whole dig is diggable soil** (stones and roots are avoided; if none is clear, the blocking cells are
   turned to topsoil, the only place grains are created), the anchor is set so that the entrance cell's
   surface point is the site, the main entrance is registered (SEALED, as its cell is solid), the midden
   is the site plus the scenario offset. SEALED is entered when the second seal cell is filled.
2. **Digging.** The queen is not a DIG worker. She removes the grains of 26 cells (10 shaft, then the
   4 x 4 chamber row by row, alternating direction, tagged QUEEN; the shaft is on the left edge of the
   chamber) at `queenDigRatio` (1.5) of the reference worker rate (`DigSystem.grainTicksAt`: the data's
   dig time, material and moisture factors, the rate in Q8, not her size), and drops every grain on the
   mound of the entrance (`DigSystem.dumpGrainAt`: the accumulator, a mound cell for every eight). She
   steps into each cell as it opens. Sealing: she walks up the shaft, marks the two top cells FILL, fills
   them one after the other (`fillTicksAt`, eight grains each from `DigSystem.drawFromMound`, which
   takes mound cells apart when the accumulator is short), steps back down and settles in the chamber.
   Soil is conserved (test: planes + entrance accumulators constant).
3. **Claustral feeding** is a period visit of the system (not the `directFeeding` flag, which the
   allocation turns off): every physiology period each hungry larva takes one portion from her protein
   buffer (`broodFed`) and one sugar portion from her reserve, through `BroodSystem.feedLarva`. At
   spawn the founding queen has `foundingReserveUgSugar` in `reserve` (no crop) and
   `foundingProteinUgPrey` in `broodFed`; those are the initial stock. `foundingQueenMetabolismRatio`
   applies to her rest cost while SEALED and NANITICS (`PhysiologySystem.queenRestScaleQ8`, a function of
   the ledger state, so a load needs no repair). The lay gate (`QueenFoundingGate`) forbids laying before
   the seal, opens at `sealed + foundingFirstEggRealDays` with the accumulator full, allows
   `foundingEggBatchCount` eggs and then **pauses until OPEN** (the numbers file 3.4 budget has no second
   batch; resuming at the first eclosion cost 8 % of the prey buffer and failed band F6), and the
   sugar-store brake does not apply while sealed. Eggs go to the QUEEN zone when there is no BROOD zone.
4. **Nanitics.** Brood laid sealed in has its `size` column set to the nanitic size (28, 0.1 mm); every
   other brood item has 0. A marked egg, larva and pupa develop in `foundingBroodDurationRatio` (5/6) of the
   stage lengths, a marked larva needs `naniticMassQ16` of a worker's protein and sugar (`BroodSystem.needOf`,
   `sugarNeedOf`; the nurses and the census use `hungry`/`feedLarva`, so they follow). The first
   `naniticCount` marked eclosions become nanitics: size from the marker, lifespan x
   `naniticLifespanRatio`, and **their stocks come out of the queen's reserve** (reserve scaled by the
   mass ratio, crop a third of the scaled cap, at most a quarter of her reserve each), so sugar is never
   created at a nanitic eclosion; later eclosions of the batch are ordinary workers (the energy of their
   full reserve is the M1 convention). Nanitics pay the mass ratio to the power 3/4 of a worker's rest
   metabolism (`PhysiologySystem.naniticRest`, integer `sqrt(m sqrt(m))`, 115/256), as the numbers file
   3.3 says. They hatch in `ledger.eclosed` like any worker.
5. **Opening.** At `naniticsToOpenCount` workers the colony marks both seal cells DIG with the AUTO bit
   (the colony's mark, not the player's); the ordinary DIG task digs them out from below (M2-G's stash
   of grains on the entrance accumulator makes a sealed nest workable); OPEN is entered when the main
   entrance flag reads OPEN, nest state 3, the metabolism ratio ends. **`allocation.ts`: a nest with no open
   entrance has FORAGE stimulus 0.** Without it the nanitics took the FORAGE task, pushed against the seal at
   three times the rest cost and starved before the third nanitic hatched in 4 of 20 seeds. Legacy
   nests always have an open entrance, so no stimulus changed there.
6. **Hazard and run end.** Until the seal is complete the queen has `foundingHazardPerGameHour` per
   physiology visit (`rand(seed, FOUND, tick, id, 0)`, death cause PREDATION). `ended` (with the tick and
   the cause of the last death, recorded by wrapping `death.die`) is set at a physiology period for a
   colony whose queen has been evaluated and which has no queen, no workers and no brood; the sim keeps
   ticking. Aggregates **463** (founding state, 6 when ended), **464** (the end cause) and **465**
   (nanitics eclosed) are written by `writeAggregates` for a founding scenario; the other words of
   448-470 are still not written.
7. **`nestSite` end to end.** `validateIntent` checks colony and world bounds (generic), the sim's
   `InputLogWriter` and reader carry kind 6 (the codec was P2's; no version change), and the real backend
   already applied `applyAndLogIntent`: a test shows the queen walking after the intent (`app`,
   `real-backend-founding.test.ts`). The F-N client sends it unchanged.
8. **Files outside the §15 row that this lane touched** (shared, small): `dig.ts` (three public methods
   for the queen: `dumpGrainAt`, `drawFromMound`, `grainTicksAt`, `fillTicksAt`; `#digTicks` shares
   `#grainTicks`), `physiology.ts` (the two hooks of items 3 and 4, null by default), `allocation.ts` (item
   5), `scenario.ts` (queen stocks, `initLaidEgg` marker, `LivingHandles.founding`), `soil-systems.ts` (the
   installer), `aggregates.ts` (item 6), `input-log.ts` (item 7), `tools/src/founding.ts` and `cli.ts`.

Tests: `founding.test.ts` (the states and their timeline, pick timeout, `nestSite` walk, refusals,
spacing, grain conservation, shaft and chamber, seal, batch and pause, nanitic size and lifespan,
protein conserved and sugar non-increasing while sealed, forage stimulus 0, nanitic rest, hazard,
run end, aggregates), `input-log-nest-site.test.ts`, the `m2-founding` variant of `save-continue`
(saves while walking, digging, sealing, laying, as nanitics hatch and after the opening), the founding
probe of `zero-alloc.test.ts`, `fm founding` (`founding.test.ts` of tools).

### M2-F measurements (2026-12-10)

- **Hashes: no legacy hash moved.** trail-toy seed 7 3000 ticks `cfcf824cd9eee1f0` (golden replay),
  war-duel seed 7 6000 ticks `e7cb84d54d7172a1`, m1-colony seed 3 3000 ticks `f04fd50efbf24d3e`.
  The golden save `m2-nest.fmsave` was re-pinned (the founding section and the queen states are new
  hashed state; `m2-nest` is a founding scenario), after the M2-BAL1 pin: tick 1200
  `4c0a9122604d9df2` -> `90804ddafb56a6dc`, continued 600 ticks `aefff4f169a5f60f` ->
  `99877edb77709fce` (the save is the moment the pick
  timeout ends, so the continuation covers the activation after a load).
- **`fm founding m2-founding --seeds 20 --gate`** (all rows pass; 40 seeds the same):
  F1 19 of 20 reach OPEN (the loss is seed 17, PREDATION; 37 of 40 over 40 seeds); F2 landing to
  SEALED median 0.574 gd (0.50-0.65); F3 SEALED to first nanitic 3.18 (2.9-3.3); F4 nanitics 10;
  F5 SEALED to OPEN 3.48 (3.0-3.7); F6 queen sugar left 27 % and protein buffer left 12.8 % of the
  start (>= 10 %), no queen starved. Timeline of one seed: pick timeout 1,200 ticks, sealed at 4,130
  (0.574 gd), first nanitic 28,246, open 29,820 (4.14 gd).
- **Open for the numbers file.** (a) F4 as a count of adults one gd after OPEN reads 15 (band 8-12):
  the sim has no brood mortality, so the 15 eggs of the batch all become workers (the band assumes
  about 12). `fm founding` judges F4 on the nanitics (10) and prints the adults as an info row. (b) F6
  protein left is 12.8 %, not the 21 % of the budget, for the same reason (15 larvae, not 13.5).
  (c) Nanitic stocks are the queen's (item 4); the numbers file's 150 ug "nanitic upkeep" does not
  cover the 223 ug the nanitics carry out of the seal. (d) In `m2-nest` the first heavy rain (gd 12)
  collapses six cells of the colony's own marked rooms and buries 11 adults, the queen among them, in
  the seed probed (M2-G addendum risk 5: the colony's span check uses the moist value); the colony is
  gone by gd 16. That is the F12 question for M2-E, not founding.
- **Zero allocation.** The founding probe (ticks 1,000 to 5,200: activation, dig, seal) allocates at the
  level of the idle nest. The activation tick itself, which generates 51,200 cells, allocates about 0.5 MB
  once (boxed 32-bit draws), no per-cell object.

## Addendum 2026-12-10: M2-BAL2, founding batch, block tunnel span, debris re-opening (`lane/m2-bal2`)

Implements section 15 of `docs/design/m2-nest-numbers.md` (commit `6a713fd`).

1. **Founding data.** `lasius_niger.json` `foundingEggBatchCount` 15 -> 12 and `foundingReserveUgSugar`
   1,100 -> 1,250 (sources unchanged, verify true). `fm founding m2-founding --seeds 20 --gate`: all rows
   pass; F1 19 of 20 (seed 17 predation, as before); F2 0.574, F3 3.18, F4 nanitics 10, **F4a adults one
   gd after OPEN 12** (band 10-13, wide 8-15, now a gate), F5 3.47, F6 sugar left 40.5 %, protein buffer
   left 30.3 %, no queen starved.
2. **R1 (`dig.ts` `#markBlock`).** For the side directions the tunnel row is
   `minY(queen) + (bh >> 1)` and the tunnel is shortened to
   `gapSide = min(autoTunnelCells, max(1, floor(spanMin x ceilingSpanRatio)))`, `spanMin` the smallest
   `#plannedSpan` over the candidate tunnel cells whose cell above is a diggable solid. The block sits at
   that gap (width from `#blockWidth` after the gap is known). The block and tunnel are then marked and
   `#overspan` is checked for every tunnel cell the colony marked; on failure the marks are restored
   (from a scratch array allocated in the constructor) and the next direction is tried. Dir 0 is
   unchanged. **Deviation from the text:** the check runs `#overspan(..., aboveMarked = true)`, which
   ends a ceiling run at a ceiling cell that is itself marked for digging. Without it the tunnel row meets
   the block's own cells, whose "ceiling" is the block's interior, and the run reads as tunnel plus block
   width, so every side block would fail. The flag is used only by this check; every other `#overspan`
   call is unchanged. No new key.
3. **R2 (`collapse.ts` `trigger`).** A landing cell keeps the tag of the air cell it was (`mark & 0xf0`)
   and gets `MARK_DIG | MARK_AUTO`; cells at or below the groundwater line (`(ly + 1) * 256 >= gw`,
   the `#markable` test) are left unmarked. It marks whatever the player has marked and is not counted
   against `autoMarkCellsMax` (the face count derives from the planes, and the debris is simply a face
   the DIG task works on). No new key.
4. **Tools.** `fm nest-rain [scenario] [--seeds N] [--days D] [--jobs N] [--gate]` (`nest.ts`,
   `nest-parallel.ts`; internal `nest-seed`): per seed alive at the end (queen and a worker), workers,
   cells fallen, collapse passes, adults and brood buried, debris re-dug (cells fallen minus debris still
   marked DIG|AUTO at the end) and A3. Gates F12 (0 buried in 90 % of seeds, at most 5 in each) and F12b
   (alive in 95 % of seeds); A3 (a tagged room whose `RoomMap.exitDistance` is 65,535, sampled every 72
   ticks from the opening of a founding colony, report only). The measurement is per seed so M2-E can
   build the year gate on `measureNestSeed`. `fm disease-bands` gates D2 (arm A of the corpse-room run:
   the share of brood-room occupants that were exposed at some tick, and a disease death in 18 of 20
   seeds) and prints the D3b expectation as 4-10x, report only.
5. **Hashes.** No legacy hash moved: trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`,
   m1-colony seed 3 3000 ticks `f04fd50efbf24d3e`, and every legacy data hash of `m2-load.test.ts` (the
   species file is only hashed for M2 scenarios). The golden save `m2-nest.fmsave` was re-pinned
   (species data is hashed): tick 1200 `90804ddafb56a6dc` -> `3f8a0f63232b3abc`, continued 600 ticks
   `99877edb77709fce` -> `d694a7206e30057a`. The `m2-founding` save-continue tests compare live runs
   and have no literal pin.

### M2-BAL2 measurements (2026-12-10)

- **`fm nest-rain m2-nest --seeds 20 --days 28 --gate`** passes: the colony is alive at gd 28 in 19 of
  20 seeds (seeds 2 and 3 now live: 1,674 and 1,774 workers; the loss is seed 17, which dies in founding
  as in `fm founding`), 0 cells fell, 0 adults buried and 0 rooms cut off in every seed (F12 0 in 20 of
  20, F12b 19 of 20, A3 0/20). Workers at gd 28 run 1,388 to 3,112. The debris re-opening of R2 is
  therefore not exercised by this run (nothing fell); it is covered by the unit tests of `collapse.test.ts`
  and `dig.test.ts`. The check covers the first rain of the year only up to gd 28; the full six-rain
  year is M2-E.
- **`fm disease-bands --seeds 20 --gate`**: D3 pass (pooled B/A 6.16), D2 pass (exposed share 0.49,
  a death in 20 of 20), D3b B/A 8.34 (report only, 4-10x expected).

## Addendum 2026-12-10: M2-C brood carrying and the CO2 slowdown as built (`lane/m2-c`)

M2-C built the §15 row (§10.3, §10.2 "effect in M2"). Where the code differs from the text above:

1. **Nurse states 4 PICK_BROOD and 5 CARRY_BROOD** (`NurseState`, `nurse.ts`). `Carried` in `tasks.ts`
   now lists BROOD 5 and SOIL 6 (dig.ts keeps its local constant). A nurse in FETCH (no portion), at the
   `nurseFindPeriodTicks` cadence, draws against `tuning.climate.broodMoveProb` (0.1, *des*; a new key
   in the climate section, so legacy data hashes are unchanged). On a hit it reads a window of
   `queryScanMax` x 2 consecutive slots from a random start (the brood "odour" reaches the whole nest:
   a spatial-hash 3 x 3 search found brood only next to the store and moved one item per thousand
   ticks) and claims the first egg, larva or pupa of its layer that lies outside the room it belongs in and that it can
   walk to (`nav.reachable`: the same room, or air all along). **Brood belongs in** the preferred
   BROOD room (egg, larva) or `preferredPupa` (pupa, which falls back to the BROOD room); a nest
   without such a room (all flooded, no tag) moves nothing. The claim is the brood's `taskTarget` = the
   nurse's id, the same claim a feeding nurse sees (`claimedByOther`), so a carried larva is not fed
   meanwhile. PICK walks straight at the item and picks it up inside the feed radius: `Flag.CARRIED` on
   the brood item, `carriedType` 5, `carriedAmount` = the brood id as an int32 (the target is
   `taskTarget`, as for corpses). CARRY steers by `Field.BROOD`, or `Field.PUPA` for a pupa (re-read each
   tick, so a larva that pupates on the way changes target), towards a waypoint drawn in the target room.
   On entering the room the item is put down at a draw inside it (`pointInRoom`) and the nurse returns
   to FETCH. A timeout of `nurseSeekTimeoutTicks`, a vanished home room or a dead or cannibalised item
   puts it down where it is.
2. **The follow pass is in `nurse.ts`**, next to the undertaker's, not in `ants.ts`: `interact` copies
   layer and position of the carrier to the item in CARRY. No `ants.ts` change was needed for it.
3. **Release paths.** A carrier that changes task (`leave`) or dies (`death.ts`, which no longer books
   the brood id as lost food) clears `Flag.CARRIED` and the claim; a pupa that ecloses in its carrier's arms loses the flag (`brood.ts`). The
   brood visual carries `BroodVisual.CARRIED` (`tasks.ts`); the nurse keeps the plain NURSE visual.
4. **Only nests with more than one listed room search.** A legacy chamber is one room, so the FETCH
   branch costs one `rooms.count` read and no draw: every legacy hash, band and bench is unchanged.
   Placement is unchanged: the queen still lays at a BROOD-zone point (else the QUEEN zone of a
   founding queen, else the chamber), so "eggs leave the queen room" works for a founding queen whose
   BROOD room is dug later, and for brood left in a room that is no longer preferred.
5. **CO2 slowdown.** `NestClimate` builds `co2SpeedQ8` (256 up to `co2OnsetQ8`, linear to
   `co2MinSpeedQ8` at 255, integer arithmetic) and `NestNavigation.speedQ8At(row, x, y)` reads the room
   id plane and that table; `AntSystem` multiplies the nest-layer speed by it after the tunnel
   congestion test (rooms only: tunnels, rock and legacy-less cells read 256). A legacy chamber has
   a CO2 index below the onset, so its speed is unchanged (hash check below).
6. **`loadExtraQ8`** (`runtime/species.ts`) had 5 entries (carried ids 0 to 4); it has 6 now, so a nurse
   carrying brood (5) reads 0 extra cost. **Latent bug, left as it is:** a digger carrying SOIL (6) reads
   `undefined`, so its activity factor is NaN and the cost of the walk is 0 (the NaN is floored into an
   integer column). Sizing the table for 6 makes digging cost the normal walking energy and moves the
   `dig.test.ts` block-room test (STORE 15 of 16 cells in 80,000 ticks). It is a numbers question for the
   balance pass (digging is free today), not for this lane.
7. **PUPA as its own zone.** `zoneKindM1` (PUPA to BROOD) was already unused by every call site since M2-N;
   pupae now have their own destination (`preferredPupa`, `Field.PUPA`). The function stays for its test.
8. **Not done.** Brood disease exposure (`nurseBroodGroomClearFraction` stays unused: there is no brood
   exposure model, and it is not trivial). Queen laying still ignores the preferred room (an egg laid in
   another BROOD-tagged room is carried afterwards). Nurses find stranded brood only in rooms they can
   reach in a straight walk (the same room or line of sight): a room that nobody visits (the
   SEEK wander follows `Field.BROOD` and so stays in the preferred room) keeps its brood until a nurse
   passes; a field towards non-preferred rooms would fix that and is M2-N's area.

Tests: `brood-carry.test.ts` (brood of the chamber ends in the preferred room; pupae go to the PUPA
room; eggs laid in the queen room leave it when a BROOD room is dug; brood leaves a flooding room;
a carried item follows, is flagged and is released when its carrier dies; the CO2 speed table and
`speedQ8At`).

### M2-C measurements (2026-12-10)

- **Hashes.** No legacy hash moved: trail-toy seed 7 3000 ticks `cfcf824cd9eee1f0`, war-duel seed 7 6000
  ticks `e7cb84d54d7172a1`, m1-colony seed 3 3000 ticks `f04fd50efbf24d3e` (the new key is in the
  climate section, which a legacy living scenario does not hash; a first version put it in `colony` and
  moved the legacy data hashes). The golden save `m2-nest.fmsave` was re-pinned because `climate.broodMoveProb`
  is part of an M2 scenario's data hash: tick 1200 `3f8a0f63232b3abc` (M2-BAL2) -> `dde02c54a17a02d3`, continued 600
  ticks `d694a7206e30057a` -> `0ae71b33d2e5feff`. The golden save has no ants at that tick, so it does not exercise carrying.
- **Gates.** `fm founding m2-founding --seeds 20 --gate`: 19 of 20 OPEN, every row as after M2-F (the
  founding nest is one room, so no carrying; its CO2 index is 255 while sealed, which slows a sealed queen
  and her nanitics to x0.75 without moving a band; the pinned seed of `founding.test.ts` went from F4a 12 to 10 adults, and the test now asserts the gate's band 10 to 13). `fm disease-bands --seeds 20 --gate` passes (D3 pooled
  B/A 6.16). The legacy bands (`fm colony m1-colony`, cut scenarios, emergence, war) are unchanged because
  every hash is.
- **CO2 in the benches.** The rooms of `bench-20k-nest` have a CO2 index of 238 to 255 (one entrance for
  20,000 ants), so everyone in them moves at x0.75 to x0.77. That is the spec's "too few shafts in a big nest";
  M2-E should give the bench nest enough entrances if it wants the old speed.
- **Tick cost** (`fm bench ... --ants 20000`, Node 22, machine load 1.1 to 1.7, alternating runs against main
  `6a713fd`): `bench-20k-living` 11.28/11.67/11.16 ms on main, 11.61/11.53/11.38 here; `bench-20k-nest`
  12.54/12.75/12.32 on main, 13.05/12.84 here (the first search window of `queryScanMax` x 8 and a
  probability of 0.25 cost +1.0 ms; the window of x 2 and 0.1 cost about +0.4 ms; the CO2 lookup about +0.15 ms).
  The nest bench was already +1.26 ms above the living bench on main (the "nest <= living + 1 ms" budget
  of the lane brief), it is +1.4 ms now.

## Addendum 2026-12-10: M2-E year gate, bench nest, UNSTABLE, aggregates, soil load, queen room (`lane/m2-e`, sim side)

1. **`fm nest [scenario] [--seeds N] [--days D] [--jobs J] [--save-seeds K] [--gate]`** (`nest-year.ts`,
   `nest-parallel.ts`; internal `year-seed`). Per seed: workers (F7), nest air cm2 (F8), deepest cell (F9),
   mound cells + `moundGrains` / 8 per worker (F10), brood in flooded rooms 0.25 gd after flooding starts
   (F13, sampled every 72 ticks), listed rooms (F14), max room CO2 index (F15), disease deaths over all
   deaths (F16), plus the rain columns of `fm nest-rain` (cells fallen, passes, buried, **re-dug**, A3) and
   A1 / A2. Bands are the numbers file section 9 with the section 16.4 values (F7 1,300-2,300 wide
   800-3,000, F8 1,000-2,500 wide 800-3,500, F10 0.5-1.1 wide 0.4-1.5); a band passes on the median and
   18 of 20 seeds in the wide band. Gates besides the bands: F12, F12b (as `fm nest-rain`), **F10c** (soil
   grains in the planes + carried + entrance accumulators equal the count when the soil was generated, in
   every seed) and **SC**, the ADR-007 save-continue gate over a year: in seeds 1..K (default 3) the run
   is saved at half the days (gd 14), loaded through the file path, continued, and the end hash and every
   checkpoint hash after the save must equal the straight run. F11 stays the `m2-rain-collapse` test.
   `RoomFlag` is now exported from `@formicarium/sim`.
2. **Soil load (numbers 16.1).** `castes.worker.soilLoadMassFraction` 0.30 (species schema, sources
   `mikheyev2004` and `pielstrom2014`, verify true); `loadExtraQ8` is `Int32Array(7)` and
   `[6] = round(walkQ8 x externalLoadCostRatio x 0.30) = 230`; BROOD stays 0. The loader throws when a
   `Carried` id has no integer entry, and `activity-factor.test.ts` checks every id for a finite factor.
   The key is hashed by M2 scenarios only (`canonical.ts` `M2_WORKER_KEYS`), so no legacy data hash moves.
   Effect on `dig.test.ts` block room: with no foragers the diggers of that test colony now starve
   (STORE stops at 10 of 16 cells in 60,000 ticks, 1 worker alive); the test tops the reserves up every
   500 ticks (16 of 16 at about tick 17,400) and asserts at least 14 of 16.
3. **`RoomFlag.UNSTABLE`** is set by `CollapseSystem.refreshUnstable` (the span rule of `trigger` with the
   moist class everywhere: a room owns a ceiling cell that would fall at moist) on the environment cadence
   after `nav.environment(row)`; `NestClimate.setUnstable` is the setter. Derived, not hashed.
4. **Aggregate words 448-470** (`aggregates.ts` `writeNestWords`, scenarios with a dig system only):
   cells dug, grains to the mound, grains on the mound (accumulators + 8 per headroom cell), marked face
   cells, air, rooms, open and sealed entrances, deepest cell (`NestTable.airDeepest`), collapses, cells
   collapsed, buried (adults + brood), flooded cells (cells of FLOODED rooms), groundwater depth, rain
   active, max CO2, brood-room temperature, and one pass over the entity columns for the soil carriers,
   brood carried and infected (state INFECTED) of colony 0. The pass runs once per aggregate write; 463-465
   (founding) are still written by the founding block.
5. **The queen lays into the preferred BROOD room** when the nest has more than one listed room
   (`QueenSystem.navigation`, `rooms.pointInRoom`); one-room nests (every legacy chamber, the founding
   chamber) keep the BROOD-zone point, so no legacy hash moves.
6. **`bench-20k-nest`**: the CO2 index of its rooms was 238-255 because the nest holds 27,000 cm2 of air for
   20,000 ants and `MAX_ENTRANCES_PER_NEST` is 4 (already used), so entrances cannot be added. The 12 rooms
   are now 24 x 32 cells (air 13,260 cm2): index 128 to 166, speed x0.91 to x1.0 (`bench-nest.test.ts`).
   `bench-20k-nest --ants 20000 --gate --max-ms 25` is a step of the CI benchmark job.
7. **Hashes.** trail-toy `cfcf824cd9eee1f0` (golden replay), war-duel `e7cb84d54d7172a1`, m1-colony seed 3
   3000 ticks `f04fd50efbf24d3e`: unchanged. The golden save `m2-nest.fmsave` is re-pinned for the new
   species key in the M2 data hash: tick 1200 `dde02c54a17a02d3` -> `f090e80aea99ecce`, continued 600 ticks
   `0ae71b33d2e5feff` -> `6e584599ed3f4ca7`. No `pnpm golden:update` of trail-toy was needed (only the
   `golden:update:save` half ran).

### M2-E measurements (2026-12-10)

`fm nest m2-nest --seeds 20 --days 28 --jobs 4`, host load average 8-20 (busy; the run took 31 minutes):

| seed | F7 workers | F8 air | F9 deep | F10 | F14 rooms | F15 CO2 | fallen | buried | re-dug |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1,777 | 1,113 | 56 | 0.626 | 1 | 37 | 0 | 0 | 0 |
| 2 | 231 | 178 | 28 | 0.771 | 2 | 9 | 0 | 0 | 0 |
| 3 | 1,877 | 1,232 | 61 | 0.656 | 1 | 41 | 0 | 0 | 0 |
| 4 | 1,830 | 1,256 | 64 | 0.687 | 1 | 42 | 0 | 0 | 0 |
| 5 | 1,873 | 1,125 | 57 | 0.601 | 1 | 38 | 0 | 0 | 0 |
| 6 | 1,830 | 1,129 | 56 | 0.617 | 1 | 38 | 0 | 0 | 0 |
| 7 | 1,760 | 1,245 | 55 | 0.707 | 1 | 41 | 0 | 0 | 0 |
| 8 | 1,857 | 1,101 | 57 | 0.593 | 1 | 37 | 0 | 0 | 0 |
| 9 | 1,423 | 44 | 14 | 0.031 | 1 | 3 | 0 | 0 | 0 |
| 10 | 1,785 | 1,209 | 57 | 0.677 | 1 | 40 | 0 | 0 | 0 |
| 11 | 2,966 | 27 | 14 | 0.009 | 1 | 2 | 0 | 0 | 0 |
| 12 | 1,903 | 1,157 | 59 | 0.608 | 1 | 39 | 0 | 0 | 0 |
| 13 | 1,934 | 1,248 | 54 | 0.645 | 1 | 41 | 0 | 0 | 0 |
| 14 | 1,818 | 1,222 | 62 | 0.673 | 1 | 41 | 0 | 0 | 0 |
| 15 | 1,862 | 1,136 | 57 | 0.610 | 1 | 38 | 0 | 0 | 0 |
| 16 | 1,859 | 1,094 | 54 | 0.588 | 2 | 39 | 0 | 0 | 0 |
| 17 | 0 (founding lost) | 16 | 12 | n/a | 0 | 0 | 0 | 0 | 0 |
| 18 | 1,567 | 1,070 | 56 | 0.683 | 1 | 36 | 0 | 0 | 0 |
| 19 | 1,645 | 1,178 | 60 | 0.717 | 1 | 39 | 0 | 0 | 0 |
| 20 | 2,427 | 59 | 24 | 0.024 | 2 | 6 | 0 | 0 | 0 |
| **median** | **1,830** | **1,129** | **56** | **0.626** | **1** | **38** | | | |

| band | median | band | in wide | result |
| --- | --- | --- | --- | --- |
| F7 | 1,830 | 1,300-2,300 | 18/20 | pass |
| F8 | 1,129 | 1,000-2,500 | 15/20 | **FAIL** (median in band, wide band 18 needed) |
| F9 | 56 | 25-70 | 17/20 | **FAIL** (median in band) |
| F10 | 0.626 | 0.5-1.1 | 16/19 | **FAIL** (median in band) |
| F13 | 0 | 0-0.05 | 20/20 | pass |
| F14 | 1 | 4-10 | 0/20 | **FAIL** |
| F15 | 38 | 0-128 | 20/20 | pass |
| F16 | 0 | 0-0.01 | 20/20 | pass |
| F12, F12b | 0 buried in 20/20; alive 19/20 | | | pass |
| F10c | grains conserved in all 20 seeds | | | pass |
| SC | 3 of 3 seeds (1, 2, 3) equal at gd 14 and 28 | | | pass |
| A1 / A2 | 0.688 / 0.075 | | | info |

- **No rain collapse in the year**: 0 cells fell in 20 of 20 seeds, so the R2 re-opening of debris was not
  exercised in a year run either (re-dug 0 everywhere). The colony marks with the rain-wet span (14.1), so
  nothing it digs falls.
- **Five seeds do not build a nest** (2, 9, 11, 17, 20): workers grow to 231-2,966 but the air stays at
  16-178 cm2 (the 4 x 4 founding chamber and its shaft, deepest cell 12-28). Seed 11 at gd 8: 77 workers,
  `markedFaceCells` 0, no diggers, tagged cells 16 (QUEEN), a ROOT line along the chamber's right wall;
  `#autoMark` never marks (cause not found; the span rule against a chamber exactly as wide as the
  rain-wet topsoil span, 4, is the first suspect). These five seeds alone make F8, F9, F10 fail the wide
  band; the other 14 live seeds have F8 1,070-1,256 (low end of the band), F9 54-64, F10 0.59-0.72.
- **F14 is 1 room in 17 of 19 live seeds**: the colony widens its first room and joins no second one
  (`rooms.count` counts rooms, tunnels are not rooms). Cause not investigated (the
  block rule of 7.3 only makes BROOD/STORE rooms when a kind is missing, and nothing else starts a second
  room). This is the designer's call (F14 6 rooms expected).
- **F7** median 1,830: in the new band 1,300-2,300; the supply lever of section 16 is not needed.
- **F15** 38: a one-room nest has no exit term.
- **Bench** (`fm bench ... --ants 20000`, Node 22, host busy: 1-minute load 2.2 at the best, 5-12 in other
  runs, so the numbers are indicative): `bench-20k-nest` 16.8 and 16.4 ms (load 2.2), `bench-20k-living`
  14.3 ms (load 2.2; a second living run at load 5 read 26 ms, a third nest run 46 ms). That is about +2.2 ms
  over living (M2-C measured +1.4 ms with the larger rooms) and well inside the CI limit of 25 ms; the
  idle-machine check of "at most 10 ms and at most 1 ms over living" (section 13) still needs an idle host.

### M2-DIG addendum (2026-12-10): colony blocks, room cap and room gap

Lane M2-DIG, found with `fm nest m2-nest --seeds 20 --days 28` (the M2-E measurements above).

**Cause A (seeds 2, 9, 11, 20 never dug).** `#markBlock` checked that the block cells were diggable but not the
tunnel cells: a ROOT line (one cell wide, running down the section along the founding chamber's wall) lay in the
tunnel of the first direction that fitted. The block and the tunnel cells on the far side were marked, the root
cell was left alone (not diggable), so no marked cell touched air: `markedFaceCells` 0, no diggers, and the next
window returned at `missing !== 0 && ...markBlock(...)` again. The span rule against the 4-wide chamber was not
the cause. Seed 11 at gd 8 showed it: block marks at x 134-139 behind the root cell at x 133. A second variant
(seed 11 after the first fix, seed 9): a block narrowed to 3 cells by the wet span (3 x 4 = 12 cells, below
`roomMinCellsCount` 16) was marked and tagged but never became a room, so the kind stayed "present" by tag count
and "missing" by rooms.

**Cause B (F14, 1 room in 17 of 19 seeds).** Rooms do not stay apart. The rule of 7.3 creates BROOD and STORE
blocks once, then only widens the most crowded room; the widened BROOD room grew over the six cell tunnel and
over the QUEEN chamber (seed 1: three rooms at gd 12, two at gd 13, one at gd 26, 1,090 cells). The founding
chamber was not counted as having every kind; the numbers file's 6 rooms had no rule that makes more than three.

**Fixes (`dig.ts`).**

1. A tunnel cell that is not air and not diggable rejects that block position; the tunnel must also meet air
   of the room it leaves (checked on the room's own edge, found with `roomBottom` / `roomSide`, not on the
   bounding box). A block narrowed below `roomMinWidthCount` or `roomMinCellsCount` is refused.
2. The block slides along the room's edge by 0, -1, +1, -2, +2, -3, +3 cells before the next direction
   (order below, right, left kept), and a missing kind whose block fits nowhere beside the QUEEN room is tried
   beside the other tagged rooms in id order (ADR 7.3 said "the QUEEN room only").
3. New tuning keys `dig.autoRoomMaxCellsCount` (250) and `dig.autoRoomGapCm` (2). A room at or over 250 cells is
   not widened: the colony digs a block of the same kind beside it, the same way as for a missing kind, and
   widens the most crowded room under the cap if no block fits (or the capped one when every room is full).
   Widening never marks a cell within `autoRoomGapCm` of another room's air, so rooms do not merge.
4. Both keys are in the M2 data hash: the legacy hashes did not move (trail-toy `cfcf824cd9eee1f0`, war-duel
   `e7cb84d54d7172a1`, m1-colony seed 3 3000 ticks `f04fd50efbf24d3e`). The golden save `m2-nest.fmsave` is
   re-pinned: tick 1200 `f090e80aea99ecce` -> `568ba7af015dc3b4`, continued 600 ticks `6e584599ed3f4ca7` ->
   `c670c0c77f61c5f2`.

**Year run after the fixes** (`fm nest m2-nest --seeds 20 --days 28 --jobs 6`, deterministic, host load 3-6):
every seed that survives founding builds a nest (seeds 2, 9, 11, 20: air 824, 572, 705, 789); F14 median 5
(19 of 20 in the wide band), F9 41, F7 1,571, F12 0 buried, F12b 19 of 20 (seed 17 dies in founding, as
before), F10c and SC pass. **F8 (median 705, 6 of 20 in the wide band) and F10 (0.489) still fail.** Cause:
`expandAboveRatio` makes the colony stop digging at air = entities inside / 2, and F7/brood are lower than in the
M2-E table, so the equilibrium is about 700 cm2, not 1,100. F7 depends strongly on the nest geometry: with
`autoRoomGapCm` 0 (rooms merge, expansion stalls) F7 rose to a median 1,995 and F8 fell to 609 in seeds 1-10;
with a cap of 400 F7 was 1,520, F8 885, F14 3. It looks like digging labour competes with foraging, so F7 and F8
cannot both be met by the room rule; that is a balance decision (`expandAboveRatio` 0.10 -> about 0.07, or the F8
band, or `cellsPerDiggerCount`), left to the designer. Open questions: (a) is 250 cells the right room cap for
F14 6 (it gives 5); (b) may a missing-kind block hang off a non-QUEEN room (7.3 wording); (c) the F8/F10 retune.

## Addendum 2026-12-10: M2-BAL3 queen placement, rule S2 (architect, for lane `m2-bal3`)

**Decision.** In a nest with more than one listed room, the queen **lives in the preferred BROOD
room**. She **walks** there through the tunnels, cell by cell, at her walking speed, when it
changes. The **QUEEN field follows her room**, so the nurses' existing GO-to-queen steering
(`Field.QUEEN`, M2-N addendum item 6) leads to her. She lays only while seated, into the room she
sits in. One-room nests (every legacy chamber, the founding chamber) are unchanged. This is rule
S2 of `docs/design/m2-nest-numbers.md` §17.6 (cited N2§17.x). It amends §6.2 (the QUEEN row), the
M2-E addendum item 5 (laying point) and ADR-008 §c.3 (placement; see the ADR-008 addendum of
2026-12-10).

### 1. Context and options

N2§17.1: with the queen in the founding chamber and the brood 15–25 cm away, a hungry queen
draws about 40 % of the nurses across the nest (seed 4, gd 26: 174 of about 400 nurses in GO in the
QUEEN room), and larvae in the preferred BROOD room starve while prey sits in the store. She needs
800–1,000 portions per game day at 300–400 eggs per day (N2§17.5).

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| (a) Queen stays; cap the nurses who may target her | Small change | 10 nurses deliver about 240 portions per game day against the 800–1,000 needed: the cap throttles laying (N2§17.5) | Rejected |
| (b) Teleport her to the preferred room | Trivial | Killed the colony within two game days in the designer's local test. Likely cause (not traced): the QUEEN field kept seeding the founding chamber, so GO nurses steered to an empty room and she got no protein | Rejected |
| (c) Move the QUEEN tag with her (retag cells) | Fields follow for free | The tags are hashed plane state that the dig rules read ("QUEEN room first", blocks beside the QUEEN room, §7.3 and the M2-DIG addendum): digging would chase the queen, and every move writes planes | Rejected |
| (d) Nurses steer to her by `Field.BROOD` when she is in the preferred room | No field change | A special case per seat; when she is anywhere else (an aborted walk, a flood) no field leads to her | Rejected |
| (e) She walks; the QUEEN field seeds the room she lives in | Biology (a queen rests with the eggs and young brood, N2§17.5); nursing walks become in-room steps; nurse code unchanged; one field recompute per move | A walk state and a seed rule that reads her columns | **Chosen** |

### 2. Where she lives and when she moves

Terms: `row` is her nest row, `P = climate.preferredBrood(row)` (§10.3, M2-N item 4), and
`S = rooms.roomAt(row, cx, cy)` is the room of her cell (0 = tunnel).

**The rule is active** for a colony's queen only when all of these hold; otherwise nothing below
runs, and her columns are not written:

- `QueenSystem.navigation !== null` and she is alive, not DYING, on a nest layer;
- `rooms.count(row) > 1`;
- the colony is settled: `foundingGate === null`, or the founding state is OPEN. Before OPEN,
  `founding.ts` owns her position (§8). New gate method `QueenFoundingGate.settled(colony)`,
  which returns `state(colony) >= FoundingState.OPEN`.

**State, in her own entity columns** (no new column, no new hash section, no layout bump). Both
columns are hashed and saved with the entity section, and no code writes them for a queen today
(checked: `taskTarget[q]` and `taskTimer[q]` have no writer outside `death.ts`'s reset):

| Column | Meaning |
| --- | --- |
| `taskTarget` (u32) | 0 = **SEATED**; otherwise **WALKING**, and the value is `1 + ((ny << 16) | nx)`, the section cell she is stepping to |
| `taskTimer` (u16) | ticks in the current state, saturating at 65,535 (time since she sat down, or walk duration) |

**Start a walk** (in `QueenSystem.#evaluate`, every `physiologyPeriodTicks`, after the ledger
update). While SEATED, `taskTimer += period` (saturating). She starts a walk when all of these
hold:

1. `P > 0` and `S !== P`;
2. `taskTimer >= queenMinStayTicks`, **or** her room is flooded (`S > 0` and
   `roomFlags(row, S) & RoomFlag.FLOODED`), which waives the wait;
3. `P` is reachable: `fields.cost(row, Field.BROOD, cx, cy) < 65,535` at her cell.

To start: `taskTimer = 0`; call `nav.reseed(row)` (§3), so the QUEEN field now seeds `P`; pick
the first next cell (below). If no neighbour improves, abort at once (§2, "Abort").

**Walk step** (in `QueenSystem.run`, every tick, before `#lay`, for each WALKING queen):

1. Let `(nx, ny)` be the decoded next cell. If it is not air (a collapse or a fill closed it), go to
   step 3 from her current cell without moving this tick.
2. Move her toward the centre of `(nx, ny)` (`nx × 256 + 128`, `ny × 256 + 128` pu) by `step`
   pu, **vertical first**. This is founding's `#stepTo` (`founding.ts`), moved to a shared pure
   helper that both systems call. `step = max(1, (queenWalkSpeedUnits + 8) >> 4)`, the founding
   formula, from the species' `foundingParams.queenWalkSpeedCmS` (1.5 cm/s for *L. niger*).
   Vertical first is safe: a 4-neighbour step stays in a straight line, and a diagonal step is
   only chosen when both orthogonal cells are air (no corner cutting, as the fields). Set her
   heading as `#stepTo` does. No tunnel congestion, CO2 or crowd factor applies to her
   (simplification, *des*). Her `speed` column stays 0, so `AntSystem` does not move her (the
   lane checks that `#move` skips her, as it does today). The living spatial-hash rebuild
   (`rebuild(..., true)`) picks up her new position each tick.
3. **At the centre**, with `cur` as her cell:
   - if `roomAt(cur) === P`, take a **seat step**: the 8-neighbour (order N, E, S, W, NE, SE, SW,
     NW; diagonals only past air corners) whose room is `P` and that strictly lowers the Chebyshev
     distance to `P`'s centroid cell (ties: the smaller squared distance, then the order). If there
     is none, she is **seated**: `taskTarget = 0`, `taskTimer = 0`. No reseed is needed, because
     the seeds are `P` either way.
   - otherwise, take the 8-neighbour with the lowest `fields.cost(row, Field.QUEEN, ·)` strictly
     below the cost at `cur`, under the same order and corner rule. If there is one, write it to
     `taskTarget`. If not, abort.
4. Each tick that ends in `rooms.count(row) <= 1` or `P === 0` also aborts. That happens when rooms
   merged, or when every BROOD room flooded.

**Abort:** `taskTarget = 0`, `taskTimer = 0`, then `nav.reseed(row)`. She is seated where she
stands. If that is a tunnel, the QUEEN field seeds her own cell (§3), so nurses still reach her.
She tries again after `queenMinStayTicks`. **Walk timeout:** in `#evaluate`, a WALKING queen with
`taskTimer >= queenWalkTimeoutTicks` aborts.

**How often.** At most one walk per `queenMinStayTicks` (0.25 game day), apart from floods. The
preferred room has no hysteresis (N2§17.5), and this cap stops the queen from following
sub-degree flips. Nurses still carry brood at once (M2-C). The M3 hysteresis of N2§17.5 stays
recommended and is separate.

### 3. The QUEEN field follows her room (amends §6.2 and the M2-N addendum item 3)

In `NestNavigation`'s effective-seed pass (`#seedsAndFields`), for a row where `rooms.count(row)
> 1` and a **seat hook** reports a queen, the QUEEN seeds are:

| Queen | QUEEN seeds |
| --- | --- |
| WALKING | every air cell of `P` (if `P === 0`, as SEATED) |
| SEATED with `S > 0` | every air cell of room `S` |
| SEATED in a tunnel (`S === 0`) | her own cell |
| no queen hook, no living queen on the row, or a one-room nest | the §6.2 rule as built (QUEEN-tagged cells, then the fallbacks) |

- **Seat hook** (set by the scenario installer, null elsewhere): `queenSeat(row): number`, with
  −1 = none, −2 = walking, otherwise `(cy << 16) | cx` of a seated queen. It resolves the colony
  of the row through `NestTable` and the queen through the **ledger** (`queenState` ALIVE,
  `queenId` → slot; alive, not DYING, kind QUEEN, on the row's layer). It allocates nothing.
- **Purity.** The seeds are a function of hashed state: the planes, her columns and the ledger.
  They change only at the moments that call `nav.reseed(row)`:
  - walk start and abort (§2);
  - topology commits (which already rerun the seed pass, so renumbered or reshaped rooms are
    handled);
  - the queen's death. `die()` on a QUEEN calls the reseed of her row through a hook, after
    setting DYING, so the field reverts to the tag rule in the same tick.

  Arrival changes nothing (`P` to `P`). `restoreDerived` rebuilds the seeds from the loaded
  columns and ledger. It must run after the entity section and the ledger are read, and the hook
  must not depend on `QueenSystem`'s or `AllocationSystem`'s slot caches, which are empty until
  their first period after a load.
- **`nav.reseed(row)`** (new, public): reruns the effective-seed pass for that row with no plane
  change and no room rebuild, and updates only the fields whose seeds changed (a seed change is a
  full recompute of that field, §6.2). It uses the preallocated buffers of the commit and
  allocates nothing. Cost: one pass over the row's air cells plus one QUEEN-field recompute, about
  once per 0.25 game day.
- **Who else reads `Field.QUEEN`**, and the effect: GO nurses go to her room, then straight to her
  (the M2-N same-room rule). That is the point of the change, and `nurse.ts` steering is
  unchanged. Undertakers in a tunnel head for the queen's room instead of the founding chamber;
  harmless. The BROOD → QUEEN and STORE → QUEEN fallbacks follow her room when those tags are
  missing. Rule **S5** (block placement by QUEEN-field distance, N2§17.4) now orders by distance to
  the queen's room, which is what it wants ("new rooms close to the queen"). So S2 lands before or
  with S5, and S5's test must set up a seated queen. The dig rules that name "the QUEEN room" use
  the **tag**, not the field, and are unchanged: the founding chamber stays the QUEEN-tagged room.

### 4. Laying (amends the M2-E addendum item 5)

- **WALKING:** no egg. `#lay` treats her like a blocked spawn: the accumulator stops at one egg
  (`acc = EGG_Q24`, the existing path), so there is no burst after the walk. At 300–400 eggs per
  game day (one egg per 18–24 ticks) a walk of 200–400 ticks costs about 10–20 eggs, at most
  once per 0.25 game day.
- **SEATED, rule active:** the egg point is `rooms.pointInRoom(row, S, lo, hi)` when `S > 0`. When
  she sits in `P`, this is exactly M2-E's point, with the same draws (`rand(seed, QUEEN, tick,
  queenId, 0..1)`). When she sits elsewhere (an abort, `P` unreachable), eggs go to her room, and
  nurses carry them to `P` (M2-C). With `S === 0`, the existing BROOD-zone chain applies.
- **Rule inactive** (one room, founding before OPEN, no navigation): unchanged.

### 5. Nurses and the queen's hunger (amends ADR-008; see its addendum)

- `queenHooks.hungry(j)` (`nurse.ts`) is also false while `taskTarget[j] !== 0` (WALKING). No nurse
  picks her as a new target during a walk. GO nurses drop her at their next `#valid` check and keep
  the portion for a larva (existing path). The allocation census counts her hunger through the same
  hook. Her buffer holds two satiety windows (one game day) of laying, so a walk of a few hundred
  ticks does not move her satiety.
- The nurse priority (queen first), the no-claim rule and trophallaxis (§d: she may receive while
  walking) are unchanged. In a legacy nest `taskTarget` of the queen is always 0, so the extra
  check is inert.

### 6. Flooding, founding, collapse

- **Flooding:** a flooded room is never `P` (M2-N item 4). If her room floods, the minimum stay is
  waived and she walks to `P`. If no BROOD room is eligible (`P === 0`), she stays; drowning
  (`water.ts`, which covers queens) applies as today. Known limit, *des*: no escape to a dry
  non-BROOD room.
- **Founding:** before OPEN, the founding chamber is the only room and `founding.ts` moves her,
  so the rule is off twice over. After OPEN, the timer starts only once a second room exists
  (it counts only while the rule is active). The first move to a dug BROOD room therefore comes
  `queenMinStayTicks` after that room appears.
- **Collapse:** a fill or collapse on her cell buries her (cause BURIED, §9.1), which goes through
  `die()` and so reseeds the row. A closed path cell triggers a replan, then an abort if no
  neighbour improves.

### 7. Data (M2-only tuning, no legacy data hash moves)

| Key | Value | Class | Converted | Note |
| --- | --- | --- | --- | --- |
| `climate.queenMinStayGameDays` | 0.25 (range 0.05–1) | behaviour, *des* | `queenMinStayTicks` = 1,800 | the follow rate of the queen; `climate` is in `M2_TUNING_SECTIONS` |
| `climate.queenWalkTimeoutS` | 300 (range 60–1,200) | behaviour, *des* | `queenWalkTimeoutTicks` = 3,000 | about 10 × the longest expected walk (30 cm at 1.5 cm/s is 20 s) |
| species `foundingParams.queenWalkSpeedCmS` | 1.5 (existing) | — | `queenWalkSpeedUnits` (existing) | reused for walks in the nest |

The game-designer may retune both keys in the numbers file. The `m2-nest` golden save re-pins if
it moves; the three legacy hashes (trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`,
m1-colony seed 3 at 3,000 ticks `f04fd50efbf24d3e`) **must not move**.

### 8. Determinism and the tick path

- Integer only, with no draws beyond M2-E's egg draws: the walk is a steepest descent on an exact
  field with fixed tie orders, and the seat step is greedy with fixed ties. No `SystemId` is added.
- No allocation: scalars in existing columns, and the reseed reuses the commit buffers. The
  allocation probe gains a two-room fixture with one full relocation (start, walk, seat, egg).
- Phase: the walk runs in the physiology phase (the QUEEN system), like founding's walk.
  Position writes there are visible to the next tick's sensing rebuild, as founding's are.
- No protocol, snapshot, input-log, entity-layout or save-format change. Her position is in the
  snapshot as before, so the renderer shows the walk.

### 9. Files and ordering (lane `m2-bal3`, sim side)

`queen.ts` (walk, seat, lay gate, timers), the shared step helper taken from `founding.ts` plus
`QueenFoundingGate.settled`, `flowfield.ts` (seed rule, `reseed`, the seat-hook type), `nurse.ts`
(`queenHooks.hungry` only), `death.ts` (the reseed hook on a queen's death), `scenario.ts` (hook
wiring), and `packages/data` (the two keys, schema, validator, runtime conversion). S1 also
edits `nurse.ts` (SEEK waypoint), so S1 and S2 stay in one lane, in the order of N2§17.6:
S1, then S2, then S3–S6. S5 reads the QUEEN field, so it comes after S2.

### 10. Tests

| Test | What |
| --- | --- |
| Walk (unit) | two-room nest: QUEEN room, and a BROOD room 20 cm away through a tunnel. After `queenMinStayTicks` the queen leaves, is in `P` within `ceil(path cm / 1.5 cm/s) × 10 + 50` ticks, her cell is air on every tick, and she lays no egg while walking and lays inside `P` afterwards |
| Field follows (unit) | QUEEN seeds are `P`'s air cells while walking and after seating; with the store in a third room, a hungry seated queen is fed within 0.1 game day; `nav-derived` equality (a fresh `NestNavigation` gives the same fields) holds with a seated and with a walking queen |
| Abort (unit) | the tunnel is filled mid-walk: she seats in place within one step, seeds become her room or cell, nurses still feed her; she retries after the stay |
| Flood (unit) | her room floods: she leaves without waiting the stay |
| Death (unit) | `removeQueen` while seated in `P`: in the same tick the QUEEN seeds revert to the tag rule |
| Save (unit, ADR-007 §7) | save mid-walk and seated, load, continue: every checkpoint hash equals the straight run |
| Legacy | the three legacy hashes above unchanged; `m1-colony` bands unchanged |
| Zero allocation | the probe of §8 |
| Census and gate (N2§17.6 S2) | seed 4 at gd 26: under 25 % of nurses in GO towards the queen; `fm nest m2-nest --seeds 20 --days 28 --gate` with S1–S6: F7 18 of 20 in the wide band, and the acceptance of N2§17.6 |

If the census still shows more than 25 % of nurses walking to her after S2, report it to the
architect and the designer, with where those nurses are. Do not cap the nurses (option a).

## Addendum 2026-12-10: M2-BAL3 as built (lane `m2-bal3`, sim side)

Rules S1 to S6 of `docs/design/m2-nest-numbers.md` §17.6 and the queen rule S2 of the addendum
above are in. How the code deviates from the text, and the measurements:

1. **S1 (nurse search).** `nurse.ts` `#seekRoom`: in a nest with more than one room a nurse with a
   portion wanders in the room that holds the most hungry larvae (ties: the preferred BROOD room,
   then the lowest id; no hungry larva: the preferred room). It is counted once per tick and nest
   from the columns (not on the dig window), so a loaded save answers like a straight run. Only
   rooms a flow field leads into qualify: the preferred BROOD room (`Field.BROOD`), a room with
   QUEEN-tagged cells (`Field.QUEEN`) or STORE-tagged cells (`Field.STORE`); the steering uses that
   field. The BROOD field is seeded in the preferred room only, so larvae in another BROOD room are
   not searched (the brood movers carry them to the preferred room). One-room nests are unchanged.
   **The "FETCH nurses stall in the QUEEN room" finding was not a bug.** Followed over 600 ticks in
   seed 4 at gd 26, no FETCH nurse stays in the QUEEN room more than 28 ticks; they are in waves
   that have just fed the queen and walk to the store (10 ticks). The crowd was the queen's feeding
   walks (S2).
2. **S3** `dig.ts` `#autoMark`: with a block being dug and a room under the cap, the most crowded
   room under the cap is widened in the same window; with every room at the cap it waits.
3. **S4** `tuning.dig`: `expandAboveRatio` 0.07, `cellsPerDiggerCount` 1, `autoMarkCellsMaxCount` 48.
4. **S5** `dig.ts` `#markBlockAny`: after the QUEEN room the tagged rooms are tried by QUEEN-field
   distance (the minimum over the room's cells; ties the lowest id), computed per call into a
   preallocated array. With S2 the QUEEN field is the queen's room, as the S2 addendum says.
5. **S6** has no code: `fm nest` prints bands, not targets, so only the test fixture changed (F14 5).
6. **S2 as built.** As specified (walk state in `taskTarget`/`taskTimer`, `QueenFoundingGate.settled`,
   `nav.queenSeat` hook, `nav.reseed(row)`, `DeathOptions.onQueenDeath`, `queenHooks.hungry` false
   while walking, `climate.queenMinStayGameDays` 0.25 and `queenWalkTimeoutS` 300, the walk step in
   the shared `stepQueenTo` of `queen-walk.ts`). Differences: (a) a seated queen calls `reseed` at
   her first evaluation after she sat down (timer 0), so the seeds take her seat within one period
   after OPEN; (b) the start does not test reachability with the QUEEN field but with `Field.BROOD`
   at her cell, and a first step that cannot improve aborts at once; (c) **flooded refuge**: with
   every BROOD room flooded (`P = 0`) she walks to the lowest-id dry room with QUEEN-tagged cells
   (`nav.queenTarget(row)`) and the QUEEN field seeds that room while she walks. The S2 addendum
   left her in the flooded room ("known limit"); seed 12 of `m2-nest` then drowned at gd 12.7
   (queen and 4 workers) and F12b failed at 18 of 20.
7. **Measurements** (`fm nest m2-nest --seeds 20 --days 28 --jobs 4 --gate`, host load 2-5):

   | Run | F7 median (wide) | F8 median (wide) | F10 median (wide) | F14 | F12b | Gate |
   | --- | --- | --- | --- | --- | --- | --- |
   | S1, S3-S6 | 1,408 (16/20) | 1,008 (14/20) | 0.881 (15/19) | 5 | 19/20 | fails F7, F8, F10 |
   | + S2 as specified | 1,885 (18/20) | 1,180 (18/20) | 0.600 (18/19) | 5 | 18/20 FAIL | fails F12b only |
   | + flooded refuge | 1,885 (19/20) | 1,180 (18/20) | 0.600 (19/19) | 5 | 19/20 | **passes** |

   Seed 17 dies in every run to the founding hazard before the colony opens (PREDATION at gd 0.3,
   founding code, not changed here). The `autoMarkCellsMaxCount` 64 lever was not needed.
   Census, seed 4 at gd 26: 0 of 243 nurses in GO towards the queen (was about 40 %). **Seed 1 at gd
   26 still has 389 of 494 nurses (79 %) in GO towards her**, spread over every room and the
   tunnels (the store holds 1.7 mg of prey, so her portions are scarce); reported to the architect
   and the designer as the S2 text asks, with no cap on the nurses.
8. **Hashes.** trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1` and m1-colony seed 3 at
   3,000 ticks `f04fd50efbf24d3e` are unchanged (their tests pass). The `m2-nest` golden save was
   re-pinned (new data bundle).
9. **Found, not fixed:** `validateState` refuses a save taken while a nurse carries a brood item
   ("carried but not a corpse", `save/validate-state.ts`): the M2-C carry sets `Flag.CARRIED` on
   brood. Loading such a save fails with `corrupt`.

## Addendum 2026-12-10: M2-BAL3 review, the queen's nurses, the S1 limit and the M2 exit review (architect, lane `arch-m2x`)

### 1. Flooded refuge: S2 revised (confirms "M2-BAL3 as built" item 6c)

**Decision.** The as-built rule replaces the "known limit" of the S2 addendum §6. The room the
queen lives in is `nav.queenTarget(row)` (`flowfield.ts`):

1. the preferred BROOD room `P`, when there is one;
2. otherwise (every BROOD room flooded or none listed) the **lowest-id dry room with QUEEN-tagged
   cells**;
3. otherwise 0: she stays where she is, and drowning applies (`water.ts`).

Every place the S2 addendum names `P` for the walk reads `queenTarget` instead: the walk start and
the minimum-stay waiver (`queen.ts` `#place`), the per-tick walk and its abort test (`#walk`), and
the QUEEN seeds while she walks (`#seedsAndFields`, seat code −2). Seated seeds are unchanged (her
room, or her cell in a tunnel).

**Review of the code** (`queen-walk.ts`, `flowfield.ts` `queenTarget`, `queen.ts` `#place` and
`#walk`, `queen-place.test.ts`):

- **Consistent.** The walk descends `Field.QUEEN`, and while she walks that field is seeded on
  `queenTarget`. Both read the same function of hashed state (planes, climate flags, her columns),
  so the walk target and the field cannot disagree. When the target changes mid-walk (a flood
  starts or ends), `environment(row)` reruns the seed pass when the climate changes, and `#walk`
  reads the new target on the same tick.
- **Pure and save-safe.** `queenTarget` reads only room tags and FLOODED flags, both derived from
  hashed planes and rebuilt by `restoreDerived`. No new state, no draw, no allocation.
- **Reachability.** The start tests `Field.BROOD` at her cell only when the target is `P`. For the
  refuge it relies on the first step: if no neighbour lowers the QUEEN cost, she aborts at once.
  Accepted: the abort is the same path as a closed tunnel.
- **Test.** "every BROOD room flooded: she walks to the dry QUEEN room" covers rule 2.
  "a flooded room waives the minimum stay" covers the waiver.
- **Why the QUEEN-tagged room, not any dry room.** It is the founding chamber, the shallowest
  listed room in practice, so groundwater reaches it last. It always carries the QUEEN tag (the dig
  rules never retag it). A "nearest dry room" rule would need a distance to every room, which no
  field gives (§3 below). Accepted for M2.

**Remaining limits, accepted for M2 (*des*):** (a) a queen seated in a **tunnel** that floods does
not get the waiver (the room is 0, so it has no FLOODED flag) and waits out `queenMinStayTicks`;
(b) if the QUEEN room is flooded too, she stays (rule 3). Both are rare in the 20-seed year
(F12b 19/20; seed 17 dies in founding). Revisit with the M3 room-graph work of §3.

### 2. Seed 1 at gd 26: the queen's nurses (a selection flaw, does not block the exit)

**Reproduced** on main `b43e238` with a scratch census, `m2-nest` seed 1. The run is
deterministic, so the numbers match the BAL3 report exactly:

| gd | nurses | GO to the queen | hungry larvae (room) | queen room / P | queen buffer / cap | prey store |
| --- | --- | --- | --- | --- | --- | --- |
| 22 | 230 | 192 | 89 (4) | 4 / 4 | 0.469 / 0.963 mg | 7.9 mg |
| 24 | 333 | 92 | 107 (4) | 4 / 4 | 0.699 / 1.40 mg | 7.5 mg |
| 25 | 342 | 0 (209 in SEEK) | 163 (4) | 4 / 4 | 0.885 / 1.72 mg | 8.7 mg |
| 26 | 494 | **389** (all with a portion) | 242 (4) | 4 / 4 | **1.025 / 2.08 mg** | 1.7 mg |
| 27 | 500 | 397 | 151 (4) | 4 / 4 | 1.244 / 2.49 mg | 0.8 mg |
| 28 | 153 | 153 (none in room 4) | 0 | 4 / 4 | 1.485 / 2.98 mg | 33 mg |

The GO nurses at gd 26 are in rooms 0 to 4 (54, 65, 76, 85 and 109). The queen never walks in
gd 16–28, and the hungry larvae are always in her room.

**Diagnosis: a hair trigger, not scarcity.** The queen is hungry while `broodFed × 2 <
queenBufferCapNg` (ADR-008, 2026-11-30 addendum §2). At gd 26 she is **15 µg under that
threshold**, which is one 15 µg portion. Even so, 389 portions (5.8 mg, three times her whole cap)
are on their way to her. The cause is three rules acting together:

1. no claim on the queen;
2. queen first in `#findTarget`, for any nurse on her layer, at any distance;
3. a binary threshold at half the cap. Every egg (3,068 ng, see below) takes her below it again.

So each egg sends every SEEK nurse in the nest towards her within one `nurseFindPeriodTicks` (5
ticks). The first arrival fills her, the rest drop back to SEEK at their next `#valid` check, and
the cycle repeats at the next egg. It also repeats whenever the cap grows. The cap follows the
**target** rate, which rises with the worker count, not the laying rate, which the M1 brake cuts
when sugar runs out (at gd 27–28 laying is 1–3 % of target). So in gd 26–28 she sits within 3–15 µg
of the threshold the whole time, and her buffer gains only 0.24 mg (16 portions) per game day,
while 150–400 nurses are committed to her. Most nurses spend their time on short GO legs. The census
catches them at the top of a cycle (gd 26) or between cycles (gd 25). Prey is not scarce in this
run (7.5–8.7 mg at gd 22–25). The 1.7 mg at gd 26 is a dip, not the cause.

**Why F7 still passes.** S2 seats the queen in `P`, and every hungry larva is also in `P` (room
4). The GO legs therefore point the right way, and a nurse that drops in room 4 finds a larva
there. The waste is detours and walking from other rooms, not starvation. Before S2 the same flaw
sent nurses away from the brood (N2§17.1 item 2).

**A number to correct (designer, N2§17.1 item 2 and §17.5).** The queen's need is not 800–1,000
portions per game day. `proteinPerEggNg` is a life-history total, converted with ×28/365
(`runtime/convert.ts` `lifeHistoryTotalNg`, ADR-001): 40 µg real is 3,068 ng per egg in the game.
The portion is a stock, 15,000 ng (`stockNg`). At 400 eggs per game day she needs about 1.23 mg,
which is **about 82 portions per game day**, roughly one every 88 ticks. My S2 addendum repeated
the old figure when it rejected option (a). S2 itself stands on its other grounds: biology,
in-room feeding walks, and the refuge. But the "a cap would throttle laying" argument against
limiting the queen's nurses no longer holds.

**Decision (follow-up lane `M2-NQ`, sim side, not needed for the M2 exit).** Match the commitment
to her demand. This is not a fixed cap, so it is not option (a):

- `#findTarget` may pick the queen only while `inboundNg < cap − broodFed`. Here `inboundNg` is the
  portion total carried by her colony's nurses in GO with `taskTarget` = her id, so the nurses in
  flight fill her to the full cap and no further. At the threshold that is about 70 portions at gd
  26, not 389. When she is under the threshold but already covered, the nurse falls through to the
  larva scan.
- `inboundNg` is **recounted from the columns once per tick and colony**, in the same pass as
  `#seekRoom`. That is derived state, so a loaded save answers like a straight run: no new hashed
  word, no save, layout or protocol change, and no allocation.
- Active only in nests with more than one room, like S1 and S2. The legacy hashes (trail-toy
  `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`, m1-colony seed 3 `f04fd50efbf24d3e`) must not
  move. The `m2-nest` golden save re-pins.
- Acceptance: the census in seeds 1 and 4 at gd 22–28 shows at most 25 % of nurses in GO to the
  queen at every sample; her protein satiety does not brake her laying (`protSat` ≥ 0.85); and
  `fm nest m2-nest --seeds 20 --days 28 --gate` still passes.
- The game-designer corrects N2§17.1/§17.5 and may add a short-horizon hunger threshold (for
  example a quarter of the cap) as a numbers-file key if the census still shows waves. Do not
  change the threshold in M2-NQ without that row.
- Ordering: after SAVE-BROOD merges, in case that lane touches the brood-carry code in
  `nurse.ts`. Before any M3 lane that edits `nurse.ts`.

Also seen, not analysed here: the sugar store is **0 mg from gd 26 to 28** in seed 1. `layRateQ24`
falls to 22 %, then 3 %, then 1 % of target, and the larvae fall from 593 (gd 26) to 1 (gd 28),
although F7 for the seed is 1,836. That is a sugar shortage in the boom. It is for the designer's
next balance look, not for M2-NQ.

### 3. The S1 limit: larvae in a room with no field (waits for M3, with the hysteresis)

S1 searches only rooms a field leads into (`#seekRoom`: the preferred BROOD room, a QUEEN or a
STORE room). Larvae in another BROOD room are reached only by the brood movers. `#findBrood`
finds them by a column probe, but `#pick` walks to them **in a straight line** (`walker.steer`),
not by a field, so a nurse in another room may never reach them before `nurseSeekTimeoutS`. That
is the M2-C "nurses reaching rooms they cannot see" remainder.

**Decision: wait for M3.** Reasons:

- In the 20-seed year every hungry larva in the census is in `P` (seed 1 above; seed 4 in the BAL3
  report). Larvae end up outside `P` mainly when `P` flips, and with no day curve in M2 it flips
  rarely (N2§17.5).
- M3 brings the day curve, so `P` will flip daily. That is when the gap starts to matter, and the
  hysteresis of N2§17.5 (a margin of a few °C, `roces1996`) is the first defence. Both belong in
  one M3 lane (working name `M3-NEST-NAV`), with an architect addendum before it starts.
- The fix needs a navigation primitive M2 does not have. The two options for that addendum:
  - (a) a ninth exact field per nest, `NURSE`, seeded on the room that `#seekRoom` picks and
    reseeded only when that room changes (the `reseed` path S2 built). It is exact and reuses the
    machinery. It costs 1/8 more field memory per nest and one recompute per change. `FIELD_COUNT`
    and the snapshot field-chunk count change, so it is a protocol addendum.
  - (b) a room graph: rooms and tunnel portals with a next-hop table per room pair, rebuilt on
    topology commits. It is cheaper in memory but needs local steering inside each room.

  Recommendation for M3: (a), unless the M3 field budget (ADR-006 §13) says otherwise. `#pick`
  then steers by the same field.
- If a seed in M2-NQ's gate shows every hungry larva outside a field-reachable room while prey is
  in the store, this decision is reopened.

### 4. M2 exit review (plan "M2 Nest" exit gate, ADR-006 §13 and §15)

**Verdict: not passed, and not "passed pending SAVE-BROOD".** The sim side of the gate (the year in
Node) passes. Three criteria have no evidence on main beyond the SAVE-BROOD bug: the save and load
time budget, the idle-machine tick budget, and a full year in the browser.
`docs/implementation-plan.md` is therefore **not** updated.

| Criterion (plan exit gate / ADR) | Evidence on main `b43e238` | State |
| --- | --- | --- |
| Founds, digs and runs a nest for 28 game days | Node: `fm nest m2-nest --seeds 20 --days 28 --gate` passes (BAL3 item 7: F7 1,885, F8 1,180, F10 0.600, F14 5, F12b 19/20; F9, F13, F15, F16, F10c, SC are gate rows of `nest-year.ts`). Browser: `e2e/nest-real.spec.ts` founds, digs a blueprint, checks 10x and runs `FM_NEST_DAYS` game days, **default 8**, in CI on three browsers (CI run 48588677407 green) | **Node pass; browser year not shown.** Needs one recorded run with `FM_NEST_DAYS=28` in Chromium (time, final workers, no page error), or an owner decision that 8 days in the browser plus the Node year is enough |
| Save, load, continue gives the uninterrupted hash | SC in `fm nest` (seeds 1–3, saved at gd 14), `save-continue.test.ts` (including `m2-rain-collapse`), the golden save cross-load in three browsers (`e2e/nest-golden.spec.ts`), the real-backend save e2e (`e2e/saves.spec.ts`) | **Blocked by SAVE-BROOD**: a save taken while a nurse carries brood fails to load (`corrupt`, BAL3 item 9). Normal play (autosave) hits this, and SC passes only because no brood is carried at the gd-14 save tick of seeds 1–3. SAVE-BROOD must add a save-continue case taken mid-carry |
| Save ≤ 2 s and load ≤ 2 s (plan; ADR-007 decision 8, "gated in CI") | ADR-007 M2-S addendum "Not done": not measured at 20,000 ants. No e2e asserts it | **Missing.** Needs a Chromium e2e on the `bench-20k-nest` state (save and load end-to-end times, gated in Chromium, reported elsewhere) |
| A chamber wider than the span collapses in the rain test | `collapse.test.ts` "the rain test of ADR-006 section 9.1 (m2-rain-collapse)" | **Pass** |
| `bench-20k-nest` ≤ 10 ms mean on an idle machine and ≤ 1 ms over `bench-20k-living` (§13) | CI gate is `--max-ms 25` (passes). M2-N (load 1–2): nest 10.90–11.11 ms, +0.1 ms over living. M2-E (busy host, load 2.2): nest 16.8 ms, living 14.3 ms, +2.2 ms. No idle measurement since M2-C, M2-G, M2-F and BAL3 landed. The absolute 10 ms also inherits the open M1 X1 (living 10.9 ms) | **Missing.** Needs a paired ABBA run of nest and living on an idle host (load < 1, quoted). If the relative +1 ms holds and only the absolute 10 ms fails by X1's margin, the architect will propose to the owner that the absolute part moves with X1 into the M1 tail. That needs the owner's yes; it is not decided here |
| M2-E "done when" (§15): `fm nest`, the bench in the CI job, the browser e2e, one golden update | All present | **Pass** |
| §13 worst tick (full recompute ≤ 5 ms) | M2-N: 8 fields in 3.4 ms, but a closing commit costs 10 ms in all (load 3–6) | Not a plan exit criterion; carried as a risk for M3 (larger sections) |

**Order to the exit:** SAVE-BROOD (in progress) → the save/load budget e2e (frontend-dev with the
developer, ADR-007 §7 "Budget" row) and the idle paired bench (developer, quiet host) in parallel
→ one 28-day browser run (tester-ui) → re-review. M2-NQ (§2) may run in parallel. It is not a
gate. When all four rows above pass, the plan row may read "M2 exit gate passed" with this table's
evidence.

## Addendum 2026-12-10: M2 exit evidence from the client side (lane `m2-x`)

Evidence for the exit checklist rows that need a browser (the table in the "M2 exit review"
addendum above):

- **Save and load budget e2e** (`e2e/save-budget.spec.ts`): present, asserting in Chromium. At 20k
  ants (`bench-20k-nest`, 45,741 live entities) the save median is 0.5 s idle-ish (load average 8)
  and 1.2 s under load 15; the load median is 0.98 s at load 8 and 2.65 s at load 15.5, so the 2 s
  load budget holds on a moderately loaded host and is exceeded only under heavy contention. Firefox
  1.65 s and WebKit 1.8 s (report only). Full table in the ADR-007 addendum of the same date.
- **28-day browser run** (`FM_NEST_DAYS=28`, `e2e/nest-real.spec.ts` "10x and game days", Chromium):
  **passed** in 5.3 minutes of wall time with no console errors. Final state at tick 201,600 (game
  day 28): 2,127 workers (490 outside), 653 brood (61 eggs, 353 larvae, 239 pupae), one queen
  (laying 53 a game day, 27 game days old), 3,496 eggs laid and 2,320 eclosed in total, 193 adult
  and 523 brood deaths, no worker starving, colony living. Run it with
  `pnpm --filter @formicarium/app run build:e2e`, then
  `FM_NEST_DAYS=28 pnpm exec playwright test -c e2e/playwright.config.ts nest-real -g "10x" --project=chromium`
  (the test's timeout rises to 40 minutes only when the variable is set; normal CI keeps 8 days).

## Addendum 2026-12-10: M2-NQ as built (S7 queen hunger, S8 dig fall-through, S9 pending-block waits; lane `m2-nq`)

Built from `docs/design/m2-nest-numbers.md` §18 and §19. **S8 amends the §17.6 S3 dig rule**
(`#autoMark`: when the chosen room marks nothing, other rooms under the size cap are tried in
crowding order, then a block beside a tagged room). **§18.4 supersedes the M2-NQ census acceptance
rows of "The queen's nurses" in the M2-BAL3 review addendum §2** (the 25 % row now reads at samples
with at least 50 nurses, the inbound limit is the horizon limit, `protSat` is read only where the
laying brake is at least 0.9).

- **S7 (nurse.ts, scenario.ts).** In a nest with more than one room the queen is hungry while
  `broodFed × 256 < cap × queenHungryQ8` (`climate.queenHungryCapFraction` 0.75 → 192), and a nurse
  may pick her only while the portions on their way (nurses in GO to her with a portion, recounted
  from the columns once per tick and colony, no saved state) stay under
  `min(cap − broodFed, max(larvaFeedPortionNg, ceil(targetRateQ24 × queenFeedHorizonTicks / 2^24) ×
  proteinPerEggNg))` (`climate.queenFeedHorizonGameDays` 0.15 → 1,080 ticks). One-room nests keep
  `broodFed × 2 < cap` and no limit. `QueenHooks.shortfall` was replaced by `inboundLimit`;
  `queenHooks` takes a `multiRoom(layer)` predicate. The loader refuses a fraction outside
  0.5-0.95 and a horizon under `nurseFindPeriodTicks`.
- **S8 (dig.ts).** `#markBoundary` returns the cells it marked; the fall-through uses a
  preallocated `#tried` array.
- **S9 (dig.ts).** A derived per-row count of pending-block cells (auto-marked, diggable solid
  cells with no air neighbour; counted with the faces on every topology commit, rebuilt on load, no
  hashed word) replaces `face > 0` in the three waits of `#autoMark` (missing kind, capped room,
  the S8 guard). `face >= autoMarkCellsMax` is unchanged. Accessor `pendingBlockCells`. The
  developer's interim `face == 0` guard on the fall-through is gone.
- **Results.** `fm nest m2-nest --seeds 20 --days 28 --jobs 4 --gate` passes: F7 1,798 (19/20),
  F8 1,304 (19/20), F9 46, F10 0.722 (19/19), F13 0, F14 7, F15 54, F16 0, F12 18/20 (exactly the
  needed 18; seeds 1 and 16 bury 2 and 1 adults), F12b 19/20, F10c, SC pass. Seeds 2, 18 and 20
  now reach F8 1,198, 1,443 and 1,320. Census, seeds 1 and 4, gd 22-28: worst share in GO to the
  queen 23 % (seed 1 gd 23, 56 nurses) and 19 % (seed 4 gd 24, 59 nurses); seed 1 gd 26 has `protSat`
  0.81 with brake 0.91 (the day before the brake falls to 0.19, the end-of-year sugar crash).
- **S9c probe, reported not met literally.** The wait returns per game day in gd 20-28 stay above
  600 in seeds 2, 18 and 20 (up to 720), but they are returns while a block is pending and the air
  now grows 17-110 cells a game day. The stall of §19.1 (marks only in the few windows after the
  last face is dug) is gone.
- **Hashes.** trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1` and m1-colony seed 3
  `f04fd50efbf24d3e` unchanged. The `m2-nest` golden save re-pinned (seed 7, tick 1,200):
  hash `047031ff9c5a5bbf` to `2cfa28083de8ee20`, continued 600 ticks `da4b27a5e81065c8` to
  `d9b35aa2cda20f32`.

## Addendum 2026-12-11: M2 exit re-review (architect, lane `m2-exit`)

**Verdict: passed with recorded deviations** (main `1453e0b`, CI green on `2beedd6`, `aa22f69`,
`88133d7` and `1453e0b`). Every item (a)–(d) of the "M2 exit review" in the addendum "M2-BAL3
review" §4 now has evidence on main. One plan criterion, the tick budget, is not met and is moved
to M3 by the owner. The other deviations are below the gate level and are recorded here so that
later lanes do not re-open them.

| Criterion (plan "M2 Nest" exit gate, §13, §15) | Evidence | State |
| --- | --- | --- |
| Founds, digs and runs a nest for 28 game days in the browser | Addendum "M2 exit evidence from the client side": `e2e/nest-real.spec.ts` with `FM_NEST_DAYS=28`, Chromium, 5.3 min wall, tick 201,600, 2,127 workers, 653 brood, queen alive, 0 starving, no console error. Node year: addendum "M2-NQ as built", `fm nest m2-nest --seeds 20 --days 28 --gate` passes | **Pass** (CI keeps 8 days in three browsers; the 28-day run is a recorded manual run) |
| Save, load, continue gives the uninterrupted hash | SAVE-BROOD `d7c6093` (ADR-007 addendum "carried brood in `validateState`"), SC in `fm nest`, `save-continue.test.ts`, the golden save cross-load in three browsers | **Pass** |
| Save ≤ 2 s and load ≤ 2 s | `e2e/save-budget.spec.ts`, `bench-20k-nest` (45.7k entities), median of 3 (ADR-007 addendum "save and load budgets measured at 20k ants"): CI Chromium save 500 ms, load 979 ms; local at load 1–7 save 660 ms, load 1,160 ms | **Pass** with deviation D2 |
| A chamber wider than the span collapses in the rain test | `collapse.test.ts` (`m2-rain-collapse`) | **Pass** |
| `bench-20k-nest` ≤ 10 ms mean, idle, and ≤ +1 ms over `bench-20k-living` | ADR-003 addendum item 12 (M2-PERF, load about 1, median of 3): living 11.65 ms, nest 14.89 ms, +3.2 ms. CI gate `--max-ms 25` passes | **Not met; moved to M3 by the owner** (D1) |
| M2-E "done when" (§15) | `fm nest`, the bench in the CI job, the browser e2e, the golden save | **Pass** |

**Recorded deviations**

- **D1. Tick budget (owner decision 2026-12-11: "Exit M2, fix speed in M3").** The §13 targets
  (nest ≤ 10 ms mean on an idle host, ≤ +1 ms over living) become an M3 item, `M3-SPEED`, and are
  not waived. The miss is 4.9 ms absolute and 2.2 ms relative. The profile in ADR-003 item 12
  puts the relative miss in the scenario's long entry path: 4,882 foragers in LEAVE and 1,429 in
  UNLOAD steering along EXIT and STORE fields every second tick. The absolute miss also carries
  the M1 X1 miss (living 11.65 ms against 10 ms). Order inside M3-SPEED: (1) the cheap JS ideas
  already named in ADR-003 item 12, a per-cell next-step table per field rebuilt in the topology
  commit (about −0.5 ms) and a separate LEAVE/UNLOAD steer cadence (about −0.3 ms); (2) only if
  these fall short, a WASM prototype of decision and movement, judged against ADR-008 §h and its
  addenda (WASM reconsidered at M3 entry). The CI gate `--max-ms 25` stays unchanged. A changed
  bench scene (shorter entry path) would need the owner's decision and does not count toward the
  target. Any idea that moves M2 hashes re-runs the year gate (see F12 below).
- **D2. Load ≤ 2 s depends on host load.** It holds on CI and on a local host at load ≤ 7, and is
  exceeded at load ≥ 15 (2.6–4.0 s), where the new worker and the first software-GL frame
  dominate. Accepted as a host artefact: the Chromium assert stays at 2 s and is not loosened;
  Firefox and WebKit are report-only. If CI flakes on it, re-measure on an idle host first
  (ADR-007 addendum, same rule).
- **D3. One `protSat` sample at 0.81** (seed 1, gd 26, brake 0.91; the brake falls to 0.19 the
  next day). The numbers file §18.4 asks `protSat` ≥ 0.85 wherever the brake is ≥ 0.9, outside
  famine, and reports but does not judge samples in the end-of-year sugar crash. This sample is
  the crash's first day (the brake is already falling), so it is ruled **in the crash: reported,
  not judged**. Condition: when the designer's sugar-crash fix lands, the §18.4 census re-runs
  and this sample must pass then. If the crash is gone and gd 26 still reads below 0.85, the
  queen's nurse selection (S7) is re-opened.
- **D4. S9c probe over 600 waits per game day** (seeds 2, 18 and 20, on 3–8 days in gd 20–28, up
  to 720). S9c is a "report it with the gate" row in the numbers file §19, not a gate. Its intent,
  no S8/S9 stall, is met: the air grows 17–110 cells a game day while a block is pending. Ruled
  **accepted**. The designer should restate the probe as what it is meant to catch (air growth
  per game day while above the comfort ratio), so that later lanes do not read a pass or a fail
  from the raw count.
- **D5. End-of-year sugar crash** (known, open). Not an M2 criterion: the year gate passes with
  it. It must be fixed before M3.8 (hibernation) and M3.2 (weather) build on the late-year
  colony, and its fix is the trigger for the D3 re-check.

**Risk: F12 stands at exactly the minimum (18/20; seeds 1 and 16 bury 2 and 1 adults).** If the
true per-seed pass rate is 0.9, a fresh 20-seed draw passes 18/20 only with probability about
0.68 (binomial: P(20) 0.12 + P(19) 0.27 + P(18) 0.29). Any lane that moves an M2 hash can
therefore fail F12 by chance alone, without a real regression. ADR-003 item 12 already rejected
`walkerSteerCadenceTicks` 3 for this reason. Rules until F12 has a margin:

1. Every lane that moves an M2 scenario hash (the sugar-crash fix, M3-SPEED's cadence idea,
   S-TER if it touches movement in M2 scenarios, any M3 lane on `ants.ts`) runs
   `fm nest m2-nest --seeds 20 --days 28 --gate` and reports F12 per seed.
2. A one-seed F12 drop to 17/20 is not judged on 20 seeds alone: the lane runs 40 seeds (1–40)
   and F12 must hold at ≥ 90 % there. If it does not, the lane stops and the designer decides.
3. Recommended designer item, before or with the sugar-crash fix: find why seeds 1 and 16 bury
   adults (which rain, which room, whether the BAL1 rain-wet span check missed them) to buy a
   margin, instead of widening the band.

**Lane order after the exit** (ADR-012 §9 order, wave 1 "after the M2 exit gate merges"):

1. **Wave 1, now:** P3 (protocol 6, frontend-dev) and D-ENV (data schemas, developer) in
   parallel; the designer's sugar-crash fix and the F12 margin item in parallel (content lane,
   `docs/design` and M2 tuning; it moves the `m2-nest` save hash only).
2. **Wave 2:** S-TER after P3 and D-ENV (its first task is to show the legacy hashes unchanged,
   ADR-012 §6.2); W-TER, R2D-TER, R3D on the client side.
3. **M3-SPEED** runs after S-TER merges, because S-TER touches the surface move branch of
   `ants.ts` and the speed lane touches its steering (ADR-012 §9 conflict note 1). Its cheap JS
   step may start earlier only if it stays out of `ants.ts` (a per-cell table in `flowfield.ts`
   is in scope; the LEAVE/UNLOAD cadence is not).
4. **M3 sim lanes** (M3.1–M3.3) rebase on S-TER (ADR-012 §11); the ENV client lanes (UI-3D, ART)
   run alongside M3. `bench-20k-terrain` keeps its own +0.5 ms gate over living (ADR-012 §10);
   the nest and terrain budgets add up for M4's five colonies (≤ 25 ms), so M3-SPEED must land
   before M4.

`docs/implementation-plan.md` now records the M2 exit as passed with these deviations, and adds
M3-SPEED to the M3 section.

## Addendum 2026-12-11: M2-BAL4 as built (lane S10)

Built from `docs/design/m2-nest-numbers.md` section 20 (S10a to S10e). Branch `lane/s10`.

**What changed**

- **S10a, S10b (D5, the end-of-year sugar crash).** A forager returning on the surface lays no
  food trail when `carriedAmount × 256 < loadNg[species][pile food] × forageTrailMinLoadQ8`
  (`ants.ts`, `#fullEnough`, one guard in the deposit branch). The key is
  `climate.forageTrailMinLoadFraction` 1.0 (0.5–1.0, schema and `x-verify`; sources
  `mailleux2000`, `beckers1993`), converted by `nest-tuning.ts` to `climate.forageTrailMinLoadQ8`
  256 and rejected outside its range by the schema validator and the loader. **Where legacy gets
  0:** `loadRuntime` copies the value to `tuning.ant.forageTrailMinLoadQ8` and sets it to 0 for a
  scenario that has neither a `soil` block nor a `biome` (trail-toy, war-duel, m1-colony and the
  other legacy scenarios), so the rule is off there. `nest.climate` keeps the loaded value for
  every scenario, which keeps the loader-coverage test meaningful. Because `climate` is hashed by
  M2 scenarios only, the canonical data of the legacy scenarios and their hashes do not move; the
  four M2 scenarios (`m2-founding`, `m2-nest`, `m2-rain-collapse`, `bench-20k-nest`) get new
  canonical-data digests in `legacy-canonical.json`, which is the designed change.
- **S10c, S10d (F12).** `DigSystem#overspan` with `aboveMarked` counts the first block cell
  (a cell whose upper neighbour is marked for digging) in the run and then ends it. `#markBlock`
  shortens a side tunnel to `gapSide = min(gap, max(1, cap - 1))`. The sand-pocket test in
  `dig.test.ts` changes from a 3-cell to a 2-cell tunnel, as section 20.6 says. A public
  `overspanAt` on `DigSystem` exists only so the S10c unit test can call the private check.
- **S10e (A4).** `fm nest` prints A4 per seed and as a median: the smallest air growth over 4
  consecutive game days in gd 14–28 on which every sample (every 72 ticks) is above the comfort
  ratio, expected at least 100, report only. A window of days k to k+3 grows
  `air(end of k+3) − air(end of k−1)`; a seed with no such window reports `n/a`. The crowding
  test is the one of `DigSystem#autoMark`.

**D3 reading (decided, coordinator).** "Not in famine" in the acceptance of section 18.4 also
excludes the satiety window after a famine ends (`queenLayingSatietyWindowGameDays`, 0.5 gd),
because `protSat` is an EMA over that window and the queen's fill is 0 while the famine lasts. A
sample is judged only if the brake is at least 0.9, the colony is not in famine and the last
famine ended at least 0.5 gd earlier. This is the reading of "outside famine" for an EMA, not a
looser band.

**Measured** (host load average 1–15 on 8 cores; numbers are deterministic):

- `fm nest m2-nest --seeds 20 --days 28 --jobs 4 --gate` passes with the values of section 20.4
  ("both rules"): F7 2,089 (band 1,300–2,300, margin to the top 211 or 9 %), F8 1,453, F9 49, F10
  0.677, F13 0, F14 7, F15 58, F16 0, **F12 0 in 20/20 (worst 0)**, F12b 19/20 alive, F10c and SC
  pass. Seed 17 dies in founding as before.
- A4: median 245; seed 15 reads 71 (under the expected 100) and seed 14 has no 4-day crowded window
  (`n/a`). Both are report only; seed 15 is the smallest colony (1,155 workers, 817 air cells).
- D3 census, seeds 1 and 4, samples every 0.5 gd (gd 22–28; `protSat` / brake / famine / nurses in
  GO to the queen of the nurses). Judged samples (brake ≥ 0.9, no famine, last famine ended ≥ 0.5
  gd before) read `protSat` 0.970–1.000 in seed 1 (gd 22.5, 23, 23.5, 24, 24.5, 26.5) and
  0.978–1.000 in seed 4 (gd 22.5, 24.5–27.5); the lowest judged value is 0.970. Samples inside the
  window or in famine are not judged: seed 1 gd 22 (0.985), 25 (0.984), 25.5 (0.905, famine), 26
  (0.923), 27 (0.823, brake 0.82), 27.5 (0.864, famine), 28 (0.779, famine); seed 4 gd 22, 23, 24
  and 28 (0.94–1.00 within 0.5 gd of a famine) and gd 23.5 (0.868, famine). S7 is not re-opened. The share of nurses in GO to the queen at the samples
  of whole game days (gd 22–28, at least 50 nurses) is at most 21 % (seed 1, gd 23: 12 of 56) and
  19 % (seed 4, gd 24: 11 of 59). A scan of every 72th tick finds shorter peaks above the 25 %
  line where the nurse count falls sharply (seed 1 53 %, seed 4 26 %); the rule of section 18.4
  is read on the per-day samples, and the peaks are noted here.
- The `m2-nest` golden save re-pins: hash at tick 1200 `2cfa28083de8ee20` → `f5f58ad588508c68`,
  final (600 ticks later) `d9b35aa2cda20f32` → `eb1d6661ad7a9fc3`. Legacy hashes are unchanged
  (trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`, m1-colony `f04fd50efbf24d3e`).

**Open (not this lane).** `m1-colony` has the same lock onto stripped piles; switching the rule on
there is one loader value (`loadRuntime`) but moves M1 hashes and bands, so it waits for the owner
(section 20.7).

## Addendum 2026-12-11: M3-SPEED-B as built (lane `m3-speed-b`, ADR-003 cadences, §13 budget)

**What changed.** The M2-PERF profile put the nest overspend in the 4,882 foragers in LEAVE and the
1,429 in UNLOAD that stepped the EXIT and STORE flow fields every tick. In a nest with several rooms
`#nestStep` already re-steered them every `walkerSteerCadenceTicks`-th tick (2). That cadence is now
its own key, `tuning.climate.nestFieldSteerCadenceTicks` (integer 1 to 5, unit Ticks, default **4**,
validator in the schema). A LEAVE or UNLOAD forager in a nest with more than one room re-steers every
4th tick, staggered by slot (`due(i, tick, 1, 4)`, so the cost is the same each tick), with the turn
limit and heading noise of the whole 4-tick interval (`sqrtDtQ8[4]`); the heading is kept between.
One room (every legacy chamber) and `dt > 1` (reduced detail) are unchanged; a war scenario
(`colonyCount > 1`) keeps 1. The other nest walkers (nurse, undertaker, idle) keep
`walkerSteerCadenceTicks` 2. "Re-steer when the cell changes" was not built: the fixed cadence is
cheaper (no cell compare on the skip path) and the M2 flows are corridors a few cells wide.

**Why 4.** Paired `fm bench bench-20k-nest` runs (fresh process per side, ABBA, host lock) of
N = 2, 3, 4, 5 against main: N = 3 saves about 0.4 ms, N = 4 and N = 5 about 1.3 ms and equal
within noise, so the smaller change of heading rate is chosen. An ant walks 0.4 s on a kept heading
at most, and the swept cell movement keeps it out of walls.

**Hash rules.** The key sits in the `climate` section, which legacy scenarios do not hash, and
`loadRuntime` sets `ant.nestFieldSteerCadenceTicks` to 1 outside the M2 bundle (the same pattern as
`forageTrailMinLoadQ8`). Unchanged: trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1`,
m1-colony seed 3 `f04fd50efbf24d3e`, the 24 legacy canonical digests. Moved on purpose: the canonical
digests of the four M2 scenarios (`m2-founding`, `m2-nest`, `m2-rain-collapse`, `bench-20k-nest`,
`legacy-canonical.json`) and the `m2-nest` golden save: hash at tick 1200 `f5f58ad588508c68` ->
`dc1783f6387c0eab`, final (600 ticks later) `eb1d6661ad7a9fc3` -> `fd47dd10eb51b923`.

**M2 gates with the new behaviour (all pass).**

- `fm nest m2-nest --seeds 20 --gate`: **F12 0 buried in 20/20** (worst 0, need 18, so the 40-seed fallback was not needed), F12b 19/20 (seed
  17 dies in founding as before), F7 2,237, F8 1,434, F9 50, F10 0.621, F13 0, F14 7, F15 59, F16 0,
  F10c and SC pass; A1 0.62, A2 0.311, A4 272 (info).
- `fm founding --gate`: 19/20 reach OPEN (seed 17 as before), F1-F6 pass.
- `fm nest-rain --gate`: F12 0 in 20/20, F12b 19/20, A3 0/20.

**Measured** (shared host, so every number has its load average; the lock serialises benches but
other agents' tests still ran, and runs at load above 5 read 2-3x too high and were dropped).
`fm bench bench-20k-nest --ants 20000 --ticks 300 --warmup 150`, main against this lane, fresh
process each, ABBA:

- Idle (load about 1.1): main 10.42 ms, this lane 9.19-9.60 ms (median 9.3 of six runs, one run
  9.91). Pair differences read -0.5 ms (one idle pair) to -1.1 ms (two pairs at load 7).
- Load 4 to 5: main median 15.40 ms, this lane 13.81 ms (6 pairs, -1.6 ms); an earlier 7-round
  series gave -1.3 ms for N = 4.
- `fm bench-pair bench-20k-living bench-20k-nest` (7 ABBA rounds, load 1.0): living 11.70 ms, nest
  14.54 ms, **delta +2.8 ms** (it was +3.2 ms); phase deltas: decision +1.23, movement +0.72, fields
  +0.27, interactions +0.34, physiology +0.11, colony +0.11 ms. The "+1 ms over living" half of the
  budget is **not met**; the absolute "10 ms mean on an idle machine" is met in the `fm bench`
  protocol (9.2-9.9 ms) and not in the `bench-pair` protocol, whose absolute numbers read higher.
- `fm bench-pair bench-20k-terrain bench-20k-nest` (5 rounds, load 3.2 at the start): the run was
  disturbed (round 1 terrain 26.3 ms); the quiet rounds read terrain 17.4 ms and nest 14.5 ms, delta
  -2.9 ms, so the nest scenario is not dearer than the garden-soil terrain scenario. Not a clean
  figure.
- CPU profile after the change (idle, 300 ticks): `#move` 10.6 %, `#steerLeave` 8.2 % (the
  4-tick steers plus the skip-path checks of 4,900 foragers), `rebuild` (spatial hash) 7.9 %,
  `#decideLiving` 5.3 %, `#forageInteract` 4.4 %, `stepPrepass` 3.4 %, flowfield `steer` 3.1 %.
  No further cheap JS win stands out in the nest decision path; `rebuild` is the sensing phase and
  outside this lane's files.

**M3-SPEED-A (lazy next-step cache, `lane/m3-speed-a`).** Cherry-picked on top and measured paired
(6 ABBA rounds, load 1.1-1.6): median 9.14 ms against 9.32 ms, a saving of 0.18 ms, under the 0.2 ms
bar. Not merged; the branch stays.

**Open.** The +1 ms over living stays open; the remaining nest overspend is decision and movement
(the larger per-cell work of nest layers), which is the WASM prototype's target if the owner still
wants it (ADR-008 section h).
