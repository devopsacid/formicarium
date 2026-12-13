# Formicarium implementation plan

Source spec: [Formicarium — ant colony simulation game spec](https://claude.ai/artifact/BVPz7RnxUQM9Mhzeviqcuc) (rev 17, read 2026-11-28).
Scope of this plan: empty repo to public MVP (spec milestones M0 to M5). Releases 1.1 to 2.0 are only outlined in section 9.

## 1. Summary

- Build order follows the spec roadmap: simulation core first, emergence proven by headless tests, content last.
- The plan adds a bootstrap step, seven architecture decision records (ADRs) written before the code they govern, and a 20,000-ant benchmark at the end of M0 (the spec decides on Rust/WebAssembly only after M1).
- Spec effort is 26 to 37 weeks part-time. Starting 2026-11-30, the MVP lands between 2027-05-31 and 2027-08-16.
- Five decisions are needed from the owner (section 2). Only D1 blocks M0.

| Milestone | Deliverable | Effort (spec) | Cumulative weeks | Latest end date |
| --- | --- | --- | --- | --- |
| M0 Trail toy | Ants find the shortest path on a flat map, in the browser | 2–3 | 3 | 2026-12-21 |
| M1 Living colony | Queen, brood, two nutrients, tasks, death | 4–6 | 9 | 2027-02-01 |
| M2 Nest | Underground cross-section, digging, founding, saves | 4–6 | 15 | 2027-03-15 |
| ENV Environments and 3D view (after the M2 exit gate; ADR-012) | Terrain height map and surface features on the 2 cm field grid, water runoff, four biomes (garden, forest floor, steppe, urban), 2D terrain layer and an opt-in three.js 3D view; the sim part lands before M3.1–M3.3, the client part runs alongside M3 | 4–6 (estimate; about 2 on the M3 critical path) | — | — |
| M3 Ecosystem | Plants, aphids, prey, predators, seasons, weather | 5–7 | 22 | 2027-05-03 |
| M4 Rivals | AI colonies, combat, territory, fog of war | 5–7 | 29 | 2027-06-21 |
| M5 Humans and MVP | House, humans, nuptial flight, tutorial, field guide, audio | 6–8 | 37 | 2027-08-16 |
| MS Species roster (after the MVP) | *Linepithema* and *Messor* playable, New Game screen (ADR-009) | 3–5 (estimate) | 42 | 2027-09-20 |

The MVP is the spec's one playable species, *Lasius niger*, in the garden. MS is post-MVP content
(owner decision O1, 2026-11-29; ADR-009 addendum 2026-11-29); it does not move the MVP date.

## Status (2026-12-11)

| Milestone | State | Evidence |
| --- | --- | --- |
| M0 Trail toy | **Done**; in production | CI green; production on `formicarium-11i.pages.dev` since 2026-11-29 (`cfd1fc0`), redeployed 2026-11-30 (`7e4842b`). |
| M1 Living colony | **Exit gate passed (2026-12-02); living scenarios enabled in the client.** X1 and the WebAssembly decision still open | ADR-008 §k passes on `m1-colony` (20 seeds) and the three cut scenarios (balance log Pass 6, `0239e5e`); S2 is report-only and B9 is proved by `trophallaxis.test.ts` (ADR-008 addendum 2026-12-02). `LIVING_SCENARIOS_ENABLED` is true (`199a700`) and the World dialog offers `m1-colony` (`6503606`). Not yet deployed. |
| War slice (M4 preview) | **Done** | ADR-011. Protocol C1 (`11361c6`), WAR-S with `fm war` and the war-duel golden, WAR-C2 client, real backend and war golden in three browsers (`cc83941`). |
| UX overhaul | **Done** | `docs/design/ux-direction.md`. Palette P2 and themes (`d08a526`), top bar, menu, World and Help dialogs (`531989b`). |
| Tutorial and hints | **Done** | `docs/design/tutorial-and-hints.md`. Mission and contextual tips (`11dce8a`, `c53e077`), tutorial scenarios (`f170e2b`). |
| Mobile (phone and tablet) | **Done** | `docs/design/ux-mobile.md`. Dock, sheets, safe areas and gestures (`ad8c288`), device-emulation geometry e2e (`0171e3a`), tutorial on phones (`578b3e8`). |
| M2 Nest | **Exit gate passed with recorded deviations (2026-12-11).** The tick budget (`bench-20k-nest` ≤ 10 ms and ≤ +1 ms over living) is not met and moves to M3 as M3-SPEED (owner, 2026-12-11); load ≤ 2 s holds on CI and at moderate host load only; `protSat` and S9c rulings, the end-of-year sugar crash and F12 at exactly 18/20 are recorded (ADR-006 addendum "M2 exit re-review", 2026-12-11) | ADR-006, ADR-007. Done: P2 protocol 5 (`620d8dc`), C2 nest numbers (`6367b70`, `b9773a2`), F-S saves UI and storage (`c3f813e`, `c9f541a`), F-N nest view and blueprint on the stub (`3bdb595`, `cc136a1`), M2-D data schemas (`69d4f1e` data, `843b1df` runtime; ADR-006 addendum 2026-12-03; the four M2 scenarios load but are in `NEST_SCENARIOS` only, not in `ALL_SCENARIOS`, client tables or benches until the sim runs them). M2-K kernel (2026-12-09, ADR-006 addendum of that date): entity layout 3, soil grid, `NestTable` over the planes with the legacy carve, entrances per nest, swept cell movement, topology commit hook, `StateSection` with `read` for the kernel sections, SystemIds 22-25; the four M2 scenarios now load and step on a carved or empty nest. M2-S save and load, sim side (2026-12-09, ADR-007 addendum of that date): every state section reads, `captureSave`/`restoreSave`/`validateState`, PENDING and the log prefix with rebase, `fm save`, `fm load --continue`, `fm replay --base`, the save-continue tests at 1x and 10x, the golden save `m2-nest.fmsave`, and the real backend saves (`canSave: true`); a game-year `fm load --continue` matches. M2-H disease (2026-12-09, ADR-006 M2-H addendum): `disease.ts`, tuning section `disease`, exposure from infectious corpses in rooms and from trophallaxis contacts, grooming, DISEASE deaths; on in M2 scenarios only, so every pinned hash is unchanged. M2-N (2026-12-09, ADR-006 addendum of that date): `rooms.ts`, `flowfield.ts` (eight exact u16 fields per nest, relaxation and recompute in the topology commit), `climate.ts`, tunnel congestion, field steering in nurse, undertaker, idle and forager LEAVE and UNLOAD; legacy chambers are one room, so no legacy hash changed. M2-G (2026-12-10, ADR-006 addendum of that date): `dig.ts` (DIG task, mound, fills and seals, colony marking, `blueprint` apply), `collapse.ts` (span rule, BURIED), `water.ts` (groundwater, clay ponds, drowning), events `rain` and `vibration` with a hashed rain clock, log kind 7 in the sim, the DIG lane of the allocation; M2 scenarios only, so no legacy hash moved (the m2-nest golden save was re-pinned); `bench-20k-nest` rooms joined to their tunnels. Left from M2-G: `RoomFlag.UNSTABLE` (needs a setter in `climate.ts`), the aggregate words 448-470 (M2-F writes 463-465). M2-F founding (2026-12-10, ADR-006 addendum of that date): `founding.ts` (queen states LANDED to OPEN, `nestSite` validate/apply and log kind 6 in the sim, row activation, shaft and chamber dug at `queenDigRatio`, sealing from the mound, claustral feeding, nanitics, the colony's opening rule, hazard, run end), founding branches in `queen.ts` and `brood.ts`, `fm founding` (`m2-founding` reaches OPEN in 19 of 20 seeds, F1-F6 pass); M2 founding scenarios only, so no legacy hash moved (the m2-nest golden save was re-pinned). Open for the numbers file: F4 adults and F6 protein assume brood losses the sim does not have. M2-BAL2 (2026-12-10, ADR-006 addendum): founding batch 12 and reserve 1,250, the block-tunnel span (R1), colony re-opening of collapse debris (R2), `fm nest-rain` (F12, F12b, A3) and the D2 gate; `m2-nest` lives in 19 of 20 seeds to gd 28 with no collapse. M2-C (2026-12-10, ADR-006 addendum of that date): NURSE states PICK_BROOD and CARRY_BROOD, carried type 5, the brood CARRIED bit, `climate.broodMoveProb`, the CO2 speed table applied to nest-layer movers; a nest with one room is unchanged, so no legacy hash moved (the m2-nest golden save was re-pinned). Left: brood disease exposure, nurses reaching rooms they cannot see. M2-E sim side (2026-12-10, ADR-006 addendum of that date): `fm nest` (year bands F7-F16, grain conservation, save-continue over a year), `RoomFlag.UNSTABLE`, aggregate words 448-470, the soil load factor (`soilLoadMassFraction` 0.30), the queen laying into the preferred BROOD room, `bench-20k-nest` rooms resized and in the CI bench job. Year run: F7 and F12/F12b, F10c, SC pass; F8, F9, F10 fail the wide band because 5 of 20 seeds never dig, and F14 reads 1 room (open for the designer). M2-E-C client (2026-12-10): F-N and F-S run on the real backend for `m2-founding` and `m2-nest` (`?scenario=` and the World menu): `SimBackendReal.readSoil` and `readCellInfo` (`nest-stream.ts`), the sim's visual codes for living colonies, a world that lists only existing nests; e2e `nest-real` (found, dig, 10x, game days) and `nest-golden` (browser cross-load of the golden save against its sidecar); no protocol change. The browser e2e of M2-E is done; left: the exit review. M2-BAL3 sim side (2026-12-10, ADR-006 addendum "M2-BAL3 as built"): nurses search the room with the hungry larvae, widening while a block is dug, dig keys 0.07/1/48, block order by distance to the queen, the queen lives in the preferred BROOD room and the QUEEN field follows her (flooded-room refuge added), F14 target 5; `fm nest m2-nest` 20 seeds: F7 1,885, F8 1,180, F10 0.60, F12b 19/20, the M2 exit year gate passes; legacy hashes unchanged, `m2-nest` golden save re-pinned. M2-NQ (2026-12-10, ADR-006 addendum "M2-NQ as built", numbers file 18-19): the queen is hungry under 0.75 of her cap and nurses commit to her only for the protein she lays over a 0.15 gd horizon (S7, nests with several rooms), the dig falls through to other rooms and blocks when the crowded room is boxed in (S8) and waits only for a pending block, not for a widening face (S9); `fm nest m2-nest` 20 seeds: F7 1,798, F8 1,304 (19/20), F10 0.722 (19/19), F14 7, F12 18/20, F12b 19/20, the gate passes; legacy hashes unchanged, `m2-nest` golden save re-pinned. |
| M3–M5 | Not started (tutorial pulled forward from M5) | |
| MS Species roster | Wave 0 done; the rest after M5 | P0 protocol contract merged (`66c075e`, `33832d0`), two-nest spike done (`d05a44f`), species numbers files (`ddcca5d`). ADR-009 addendum 2026-11-29. |

M1 exit gate (ADR-008 §k, 20 seeds, median in band and ≥ 18 of 20 seeds in the wide band), Pass 6
of `docs/design/m1-balance-log.md`:

| Plan criterion | Tests | State |
| --- | --- | --- |
| Grows from 10 to 1,000 workers | B2 (and B1, B3, B10) | pass: B1 7.10, B2 18.29, B3 3.33 game days; B10 plateau 1,675 (all 20/20) |
| Sugar cut: forager deaths rise, brood continues | S1–S4 | S1, S3, S4 pass; S2 report-only (owner, 2026-11-30): the first deaths are nurses and idle ants |
| Protein cut: workforce survives, no new brood | P1–P4 | pass (P1 0.116, P2a 0.032, P2b 0, P3 0.032, P4a 0) |
| Queen removed: no new workers after one brood cycle | Q1–Q4 | pass |
| 30–40 % idle in a fed colony | B4 | pass: median 0.3987, 19/20 (after `taskQuitPerEvaluationProb` 0.007) |
| Colony shape | B5–B8 | pass (B8 now net intake at the piles, band 1.8–2.8: 2.30) |
| Trophallaxis spread | B9 | proved by the sim test `trophallaxis.test.ts` |
| Tick budget | X1: `fm bench bench-20k-living --gate --max-ms 10`, idle runner | **not met, 14.1 to about 10.9 ms** (PERF-JS 2026-12-09, Node 22.22.1, load about 1): active list -0.7, strided scans -1.4, walker steer cadence 2 -1.0 (owner-approved, hashes moved); `#explore` has no anomaly (ADR-008 addendum 2026-12-09). Cold idle runs 9.14 and 9.77 ms (gate passes), back-to-back runs 10.8 to 11.0 ms (gate fails); p95 12 to 13.7 ms. 10x: 10.8 ms whole surface near, 7.5 ms with a corner focus (`fm bench --reduced-detail`). PERF-JS2 (2026-12-09): pile-reject grid in `#pickup` landed (hash-identical, no measurable gain); random-search steer cadence and 10x physiology stride measured or ruled out, no gain (ADR-008 addendum). The remaining 0.9 ms needs the brood slot range (not approved) or a column-layout change |
| M0 regression | X2: emergence unchanged, golden replay in three browsers and Node | pass; goldens unchanged |
| Rust/WebAssembly decision | final, against ADR-008 §h | **decided 2026-12-09**: no WASM now; a JS performance pass (lane PERF-JS, incl. every-second-tick re-steer, approved) runs before M2-K; WASM reconsidered after the pass, after M2-E and at M3 entry (ADR-008 addenda 2026-12-03 and 2026-12-09). **Closed 2026-12-13**: after ADR-013 the owner stopped WASM (JS only, no Rust or AssemblyScript; ADR-013 addendum 2026-12-13) |

The colony gate is met, so the M2 sim lanes may start (ADR-006 §15 wave 0 is closed). X1 and the
WebAssembly decision are carried as an M1 tail item: run X1 on an idle machine before M2-K, so
that `bench-20k-nest` (≤ 1 ms over `bench-20k-living`) has a clean baseline. Other M1 tail items
(ADR-008 addendum 2026-12-02, item 11): activity factor about 2.7 against the 2.2 budget, and
nurse-swing damping (numbers file D3.4).

### Next milestones (2026-12-11)

The M2 exit gate passed on 2026-12-11 with recorded deviations (ADR-006 addendum "M2 exit
re-review", which also sets the order below).

1. **ENV wave 1** (ADR-012 §9): **P3** (protocol 6) and **D-ENV** (biome data schemas) in
   parallel. Alongside them, the designer's **end-of-year sugar crash** fix and the **F12 margin**
   item (why seeds 1 and 16 bury adults); after the fix the §18.4 `protSat` census re-runs.
2. **ENV wave 2:** **S-TER** after P3 and D-ENV (legacy hashes unchanged first); W-TER, R2D-TER
   and R3D on the client side.
3. **M3-SPEED** after S-TER (both touch `ants.ts`), JavaScript only: steps A and B are done; WASM
   was rejected by the owner on 2026-12-13 (ADR-013 addendum of that date). The hash-neutral JS
   leads of that addendum run next, ranked: `#findCorpse` (terrain), nest forage steering, the nest
   movement branch, nurse room search and dig marking, field chunks. Leads 2 and 3 edit `ants.ts`
   and run one at a time. Tunnels and underground nests are never cut or simplified for speed.
4. **M3 Ecosystem** sim lanes rebase on S-TER; the ENV client lanes (UI-3D, ART) run alongside.
   Then M4 (which absorbs the war slice) and M5; MS after M5.
5. **F12 rule** until it has a margin: every lane that moves an M2 hash runs
   `fm nest m2-nest --seeds 20 --days 28 --gate`; a drop to 17/20 is judged on 40 seeds.

M0 exit gate:

| Criterion | Result |
| --- | --- |
| Shortest-path emergence > 80 % | Passes for distance ratios ≥ 1.5 with ≥ 20 points of lift over a no-trail control. Ratio 1.2 is reported only (88 %, 16/20 seeds). At equal distance each colony locks onto one pile. See the README section "What emergence shows". |
| Golden replay identical on three browsers and Node | Passes. |
| 5,000 ants at 60 fps on the reference laptop | Not measured. This host renders with software GL; render CPU is 1–3 ms per frame. Needs a real-GPU run. |
| 20,000-ant benchmark ≤ 10 ms mean | 6.1–6.2 ms mean on an idle machine (Node, i5-8365U). Load-sensitive (12–78 ms with other agents running), so no Rust/WASM prototype is triggered yet. Re-measure on an idle machine after each milestone. |

Decisions taken while building M0 (recorded in ADR addenda):

- The home marker is laid only within 120 cm of the nest (`homeDepositRangeCm`). A map-wide home marker makes fields the bottleneck: field-step p95 rose to 19–33 ms.
- No-entry repels carriers too. Depleted piles get no-entry laid on them.
- The default `trail-toy` scene has two near piles, so the first delivery comes at a median of 59 s at 1× (it was 337 s).
- Open for the owner:
  - Play length: a full colony life of 5–15 game years is 21–84 h at 1×, against the spec's 8–15 h.
  - The human weekly routine: one 7-day week is one season.

### Species roster (owner decisions 2026-11-29)

The owner wants the player to choose the species at the start. `docs/design/species-research.md`
picks six species by Blue Ocean value; `docs/adr/009-species-and-biomes.md` fixes the structures
and the lane split. The owner decided ADR-009 §10 O1 and O3–O8 on 2026-11-29 (ADR-009 addendum
2026-11-29):

- **O1:** the roster comes **after M5**. The MVP keeps the spec's one playable species,
  *Lasius niger*, in the `garden` biome. Species are post-MVP content (1.0+).
- **O3:** three biomes: `garden` (and its `garden_warm` variant), `arid_saltpan` for
  *Cataglyphis*, `rainforest` for *Atta* and *Eciton*. The chosen species decides the biome.
- **O4:** *Linepithema* and *Messor* are open from the start, with difficulty badges.
- **O5:** budding species score by surviving budded nests and their queens; flying species keep the
  daughter-colony score.
- **O6, O7:** keep the sourced 16 % *Linepithema* brood survival and raise laying; *Messor* in its
  Retz form.
- **O8:** the "nest site" tool for budding species is in.

| Release | Playable species | Biome | New engine work |
| --- | --- | --- | --- |
| MVP (M0–M5) | *Lasius niger* | `garden` | as in section 6 |
| MS, after M5 | *Linepithema humile*, *Messor structor* | `garden_warm`, `garden` | species schema v2 with castes and mechanics; several queens and up to 16 nests per colony (12 for *Linepithema*); budding and relocation; seeds, granary and seed opening; minor and major castes; biome and start data; New Game screen (EN/SK) |
| later, in order | *Cataglyphis fortis*; *Atta*; *Eciton burchellii* | `arid_saltpan`; `rainforest`; `rainforest` | M3 temperature field, trails off, path integration with error, swept movement at 50 cm/s; fungus garden, 4+ castes, aggregate populations (ADR-010); mobile bivouac nest, brood cycle, swarm raids, fission |

- **MS (species roster)**, after the M5 exit gate: about 3–5 weeks (estimate). Work packages D1,
  S-A, S-C1, S-C2, S-B, F1, F2, C1 and S-E (ADR-009 §8.2). Wave 0 is done: P0 protocol contract
  (`66c075e`, `33832d0`), two-nest spike (`d05a44f`), species numbers files (`ddcca5d`).
- M2 already builds what MS needs from the nest kernel (entity column `nest`, 16 nest rows, nest
  rows created at run time); ADR-006 §14.
- Open for the owner: O2 (spec doc roster text), whether *Messor* buds (so O5 gives it a score),
  and the version numbers of MS and later releases.

### War slice (M4 preview)

The owner asked on 2026-11-30 for two colonies that attack each other. The design is
`docs/adr/011-two-colony-war-slice.md`. ADR-010 stays reserved for aggregate populations, as
ADR-009 says. Combat values come from `docs/design/war-numbers.md` (lane WAR-D).

- **What it is.** Two M0 toy colonies on the surface, with these parts of M4.1 and M4.2:
  - identity by colony id;
  - engagements with up to 6 holders, local advantage and home ground;
  - injury, death and corpses carried home as food;
  - alarm recruitment, raids, and an outcome by elimination, raided-out nest or timeout.
- **Control.** The player brushes for colony A (with an alarm brush). Colony B is a rule-based AI
  that paints through the same brush path. In the `-watch` scenarios both colonies are AI.
- **Independence.** It does not wait for the M1 exit gate. A `CombatAdapter` lets M1 colonies
  plug in later (ADR-011 §9).
- **Lanes, in this order:**
  1. C1, the protocol contract: snapshot layout 5;
  2. WAR-S (sim, data, `fm war`) and WAR-C2 (render, ui, app, e2e) in parallel;
  3. C2 wires the real backend after WAR-S merges, and after M2-FN for the client hot files.
- **Gates:**
  - symmetric win rate in band;
  - square law in a 2:1 arena;
  - a war golden replay in Node and three browsers;
  - `war-bench-10k` ≤ 10 ms on an idle machine;
  - the trail-toy golden unchanged.
- **Status:** done (2026-11-30): C1, WAR-S, WAR-C2 and C2 merged; war scenarios in production since `7e4842b`.

### Environments and 3D view (ADR-012, owner decisions 2026-12-10)

The owner asked for 3D maps where the simulation runs, and for four environments where ants
live. The design is `docs/adr/012-terrain-environments-3d-view.md`.

- **3D is a view.** The sim stays the layered 2.5D grid (surface top-down plus nest sections),
  deterministic at 20,000 ants. Terrain adds a height map and feature kinds on the 2 cm field grid
  and water on the 16 cm environment grid; only water is tick state.
- **Environments** are biome files (ADR-009 §5.1, pulled forward): `garden` (*Lasius niger*),
  `forest_floor` (*Formica*, species to be chosen), `steppe` (*Messor*), `urban`
  (*Linepithema*). All four are playable with *L. niger* until MS pairs the species.
- **Lanes, in this order:** ENV-C (numbers) and R3D-S (three.js spike) now; P3 (protocol 6) and
  D-ENV (data) after the M2 exit gate; S-TER, W-TER, R2D-TER, R3D; UI-3D and ART; E-ENV.
- **Gates:** terrain cost on the same world off/on (`fm bench-pair bench-20k-terrain bench-20k-terrain --baseline-no-terrain`, dry, idle): code ≤ +0.5 ms, behaviour ≤ +0.5 ms, total ≤ +1.0 ms; rain code ≤ +1.0 ms (ADR-012 addendum "terrain sim budget ruling", 2026-12-11; S-TER measured code +0.81, total +1.29, so lane `ster-perf` fixes it before E-ENV); an `env-garden` golden in
  Node and three browsers; legacy goldens unchanged; 3D chunk ≤ 250 KB gzip and lazy; 3D e2e
  and screenshots in both themes.
- **Open for the owner:** ADR-012 §13 (E1–E10).

## 2. Decisions needed before or during the build

| # | Decision | Needed by | Recommendation |
| --- | --- | --- | --- |
| D1 | Time scales. The spec says movement and pheromone decay "run on" the 120:1 day clock, but an ant at 3 cm/s compressed 120:1 would cover 36 cm per 100 ms tick, which makes trail following impossible. | Start of M0 | One sim clock where 1 sim second is 1 real second at 1×. Speeds and pheromone half-lives use real values (this matches `trailHalfLifeS: 240` and the 4 min half-life). A day is 720 sim seconds. Life-history durations are scaled by 28/365 in days. Every energy flow is multiplied by 120 (metabolism, plant growth, and the value of each carried load and trophallaxis transfer), because a 12-minute day holds only 1/120 of a real day's foraging trips. Adopted as a working decision in ADR-001. |
| D2 | Art direction (spec open question 2) | Start of M5 | Use procedural vector placeholders through M4. Decide after M2, when both views exist. |
| D3 | Underground model (spec open question 3) | Start of M2 | Keep the side cross-section. M0 and M1 already carry a layer id on every position, so a change later costs only M2 work. **Confirmed in ADR-006 (2026-11-29).** |
| D4 | Languages (spec open question 5) | Start of M1 | All UI and field-guide text goes through message keys from M1. Ship English first; adding Slovak and Czech is then content work. |
| D5 | Business model and telemetry (spec open questions 4 and 8) | Start of M5 | Telemetry needs an endpoint, consent and a privacy page, which conflicts with "no backend". Leave it out of the MVP unless the business model needs it. |

## 3. Spec points that need care

These are places where the spec is achievable only with a specific technique. Each is covered by an ADR or a test.

1. **Cross-browser determinism.** Golden replays must hash identically in Chrome, Firefox and Safari. `Math.sin`, `Math.pow`, `Math.exp` and `Math.atan2` are not bit-identical across engines. The sim uses integer and fixed-point maths, lookup tables for trigonometry and the sigmoid, and `Math.fround` with only `+ − × ÷ sqrt` for Float32 fields. Lazy evaporation `k^Δt` uses a precomputed table, not `Math.pow`.
2. **Memory.** A dense pheromone field for one colony and type is 1,500 × 1,500 Float32 = 9 MB; nine types and five colonies would be 405 MB. Fields must be sparse from the first version (16 KB per 64 × 64 chunk), with a hard chunk cap and a test for the freeing rule.
3. **Environment fields per 1 cm cell** (temperature, moisture, light) would cost 9 million cells per field. Store them on a coarse grid (16 cm cells, 188 × 188) and sample by lookup.
4. **SharedArrayBuffer** needs COOP and COEP headers on the dev server and the host. The snapshot fallback (transferable copy per tick) is built in M0 and tested in CI, not left for later.
5. **No global food counter.** Panel totals are sums over ants and stores. The colony panel must read aggregates the sim publishes once per tick, not scan entities on the main thread.
6. **Energy conservation.** "Nothing is spawned from nothing" becomes an invariant test in M3: a ledger of energy in (sun, human food) and out (respiration, decay) must balance against the total stored in organisms.
7. **10× speed.** 100 ticks per second at 25 ms each does not fit in real time. The reduced-detail path (far agents at one fifth rate) must be deterministic too, so it is part of the tick scheduler in M0, with a replay test at mixed speeds.

## 4. Repository and tooling

```
formicarium/
  packages/
    sim/        simulation kernel and systems; no DOM, no dependencies
    data/       species, animals, plants, maps, tuning as JSON + schemas + generated types
    protocol/   intents, snapshot layout, save header (shared by sim, render, ui, server)
    render/     PixiJS 8 renderer; reads snapshots, never writes state
    ui/         Preact panels, tools, time bar, i18n messages
    app/        Vite entry, worker bootstrap, service worker, storage
    tools/      headless CLI: run, replay, bench, emergence, balance
    server/     empty until 2.0
  docs/
    adr/        architecture decision records
    spec.md     exported copy of the spec, so agents and CI can read it
  e2e/          Playwright: golden replays, UI flows, performance scene
```

- pnpm workspace, TypeScript strict, Vite, Vitest, Playwright (Chromium, Firefox, WebKit).
- Lint rules in `packages/sim`: no `Math.random`, `Date`, `performance`, no DOM globals, no transcendental `Math` functions, no imports outside `sim`, `data` and `protocol`.
- UI library: Preact (the spec allows Preact or Solid; Preact has the smaller runtime and wider tooling).
- CI gates on every branch: typecheck, lint, unit tests, emergence tests (short set), golden replay on three browsers, benchmark scene under the tick budget. Nightly: long emergence tests and balance runs.

## 5. Architecture contracts (ADRs, written before the code)

| ADR | Fixes | Written in |
| --- | --- | --- |
| 001 Time scales | Sim second, day, year, life-history scaling, energy-rate scaling (D1) | M0 week 1 |
| 002 Determinism | Numeric types, fixed-point formats, lookup tables, RNG, iteration order, state hash | M0 week 1 |
| 003 Entity storage | Structure-of-arrays columns from spec section 13, fixed capacity, free list, id + generation | M0 week 1 |
| 004 Sim-render bridge | Multi-slot snapshot in SharedArrayBuffer (five slots, lock-free; two buffers cannot give two consecutive ticks without blocking the worker), fallback copy, aggregates channel, intent queue, input log | M0 week 1 |
| 005 Data schema and units | One JSON schema per data kind, units in field names, mandatory `sources`, generated types | M1 start |
| 006 Layers and navigation | Surface, underground and indoor as layers linked by entrances; soil grid, digging, collapse, flooding, rooms and climate, founding; distance fields; home vector | Written 2026-11-29 (proposed) |
| 007 Save format | Hashed state plus pending input and log, compression, IndexedDB slots, export and import, migrations, save-continue guarantee | Written 2026-11-29 (proposed) |
| 008 M1 colony model | Energy, brood, trophallaxis, tasks, death, aggregates | M1 (with as-built addendum) |
| 009 Species and biomes | Species schema v2, multi-nest colonies, biomes, New Game flow | 2026-11-28; owner decisions 2026-11-29; built after M5 |

Core rules these ADRs encode:

- **RNG:** counter-based hash of (seed, system id, tick, entity id, draw index). Results do not depend on iteration order or on which agents were skipped by level of detail.
- **Positions:** Int32 fixed-point at 1/256 cm; heading as uint16 (65,536 steps per turn).
- **Tick:** 100 ms of sim time, system order exactly as in spec section 13; staggered work is scheduled by `(slot index + tick) mod n`.
- **Intents:** the only write path into the sim. Each is stamped with the tick it applies on and appended to the input log.
- **State hash:** computed over all component columns and chunk tables every N ticks; the unit of comparison for replays and saves.

## 6. Milestones

Each work package (WP) is one lane: it has an owner agent, tests written first, and ends with a review by `tester` (sim) or `tester-ui` (browser) and `code-reviewer` before merge.

### M0 Trail toy (2–3 weeks)

| WP | Scope | Owner | Tests |
| --- | --- | --- | --- |
| M0.1 Bootstrap | Workspace, lint rules, CI, COOP/COEP headers, export spec to `docs/spec.md` | devops | CI green on an empty sim |
| M0.2 ADRs 001–004 | Section 5 | architect | Reviewed by owner |
| M0.3 Kernel | Fixed-point maths, lookup tables, RNG, entity store, tick scheduler with speed levels, intent queue, input log, state hash | developer | Unit tests; same seed and log give the same hash twice |
| M0.4 World | Flat surface grid in 64 × 64 chunks, one nest entrance, finite food piles | developer | Unit |
| M0.5 Pheromone fields | Sparse chunks at 2 cm, deposit, lazy evaporation, 5-point diffusion across chunk borders, allocation and freeing; food, home and no-entry types | developer | Half-life within 1 %; mass conserved by diffusion; chunks freed |
| M0.6 Ant agent | Correlated random walk, two-antenna sampling, sigmoid turn, repel response to no-entry, pick up and drop, home vector, spatial hash by counting sort | developer | Unit; ant returns home with no trail |
| M0.7 Headless CLI | `run`, `replay`, `bench`, `emergence` commands | developer | Used by CI |
| M0.8 Worker bridge | Sim in a Worker, snapshot buffers, fallback path, pause/1×/3×/10× | frontend-dev | Both paths in e2e |
| M0.9 Renderer | Pixi 8 stage, pan and zoom camera, ant sprites with interpolation, pheromone overlay textures per chunk, food | frontend-dev | Screenshot and frame-time e2e |
| M0.10 UI shell | Time bar, pheromone brush (food trail, no-entry; size and strength), debug HUD | frontend-dev | Brush stroke appears in input log and replays |

Exit gate:
- Two food sources at unequal distance: over 80 % of traffic ends on the shorter path (headless, 20 seeds).
- Golden replay hash identical on three browsers and Node.
- 5,000 ants at 60 fps on the reference laptop.
- **Added:** 20,000-ant benchmark of the M0 systems. If the tick is over 10 ms (40 % of the 25 ms budget, with most systems still missing), prototype the Rust/WebAssembly field and agent step now instead of after M1.

### M1 Living colony (4–6 weeks)

The nest is a single flat chamber on its own layer until M2, so all nest logic is written against the layer interface.

| WP | Scope | Owner |
| --- | --- | --- |
| M1.1 Data package | ADR-005, species schema, `lasius_niger.json` with sources, tuning file, schema validation in CI | game-designer + developer |
| M1.2 Physiology | Crop, private reserve, metabolism by activity, ageing, death causes | developer |
| M1.3 Two nutrients | Carbohydrate and protein items, carrying, stores | developer |
| M1.4 Trophallaxis | Contact transfer, no global counter, published aggregates | developer |
| M1.5 Queen and brood | Laying from food, egg, larva and pupa stages, feeding, caste by nutrition, famine cannibalism | developer |
| M1.6 Task allocation | Stimulus maps, eight thresholds per ant, age bands, idle reserve, policy sliders with brood-cycle delay | developer |
| M1.7 Death and hygiene | Corpses, death cue, undertakers, midden | developer |
| M1.8 Colony panel and inspect | Population pyramid, stores, brood pipeline, births and deaths by cause; click-to-inspect; i18n keys (D4) | frontend-dev + ui-designer |
| M1.9 Balance pass | Tune growth curve against published L. niger colony growth | game-designer |

Exit gate (headless emergence tests):
- A colony grows from 10 to 1,000 workers.
- Sugar cut: forager deaths rise, brood continues. Protein cut: workforce survives, no new brood.
- Queen removed: no new workers after one brood cycle.
- 30–40 % of workers idle in a fed colony.
- Final Rust/WebAssembly decision, as in the spec.

### M2 Nest (4–6 weeks)

| WP | Scope | Owner |
| --- | --- | --- |
| M2.1 ADRs 006–007 | Layers, portals, navigation, save format; confirm D3 | architect |
| M2.2 Underground grid | Cross-section per nest, 1 cm cells, materials with hardness and stability, roots and stones | developer |
| M2.3 Digging | Dig sites, grain removal (8 per cell), soil carrying, mound built from displaced cells, entrance sealing | developer |
| M2.4 Collapse and flooding | Support-span rule, moisture and vibration triggers | developer |
| M2.5 Navigation | Portals between layers, flow field to the entrance recomputed on tunnel change, tunnel capacity and congestion | developer |
| M2.6 Chambers | Room detection, tags, stimulus per tag, coarse climate per chamber (temperature, humidity, CO₂), brood moved to follow warmth | developer |
| M2.7 Disease | Infection from corpses and waste, contact spread, grooming | developer |
| M2.8 Founding phase | Queen lands, digs, seals in, raises nanitics from reserves; threats end the run | developer + game-designer |
| M2.9 Save and load | Binary snapshot, compression, IndexedDB slots, file export and import, version header | frontend-dev + developer |
| M2.10 Nest view and blueprint tool | Cross-section rendering, split screen, tunnel and chamber marking, tags | frontend-dev + ui-designer |

Lane split, file ownership and order: ADR-006 §15 (P2, C2, M2-D, M2-K, M2-N, M2-G, M2-H, M2-F, M2-C, F-N, M2-E) and ADR-007 §9 (M2-S, F-S). M2.1 is done (ADR-006, ADR-007).

Exit gate:
- A player founds, digs and runs a nest for a full game year (28 days) in the browser.
- Save, load, and continue gives the same state hash as an uninterrupted run; save and load each take 2 s or less.
- A chamber wider than the span collapses in the rain test.
- **Added:** `bench-20k-nest` at most 10 ms mean in Node on an idle machine and at most 1 ms over `bench-20k-living` (ADR-006 §13).

**Passed with recorded deviations on 2026-12-11** (ADR-006 addendum "M2 exit re-review"): the first three
criteria pass; the added tick budget is not met (nest 14.89 ms, +3.2 ms over living, ADR-003 addendum item 12)
and moves to M3 as M3-SPEED by owner decision.

### M3 Ecosystem (5–7 weeks)

| WP | Scope | Owner |
| --- | --- | --- |
| M3.1 Clock and environment | Day, season and year; temperature, moisture and light on the coarse grid; activity and brood speed by temperature (lookup table for Q10) | developer |
| M3.2 Weather | Rain, heatwave, frost, wind, thunderstorm; rain multiplies surface evaporation by 10 | developer |
| M3.3 Garden map | Seeded generator for the 30 × 30 m plot: lawn, beds, paving, compost, tree, pond (house shell only) | developer + game-designer |
| M3.4 Plants | Biomass, sap, flowering, roots, nectar, seed fall, seeds sprouting at the midden | developer |
| M3.5 Animal framework | Shared stat block, behaviour templates grazer, ambusher, hunter and flyer; data files for MVP animals | developer + game-designer |
| M3.6 Aphids | Herd growth, tending, honeydew, guarding, relocation, overwintering eggs | developer |
| M3.7 Population model | Counts per unloaded chunk with logistic growth and predation; deterministic conversion to agents and back | developer |
| M3.8 Hibernation | Retreat, laying stops, fat reserves, winter fast-forward with a loss summary | developer + frontend-dev |
| M3.9 Energy ledger | Invariant test from section 3, point 6 | developer |
| M3.10 Overlays and art | Temperature, moisture and food overlays; biome tiles; weather effects | frontend-dev + illustrator |
| M3-SPEED Nest tick budget (carried from M2, owner 2026-12-11) | `bench-20k-nest` at most 10 ms mean on an idle machine and at most 1 ms over `bench-20k-living` (ADR-006 §13; measured 14.89 ms and +3.2 ms). Order: first the cheap JS ideas (a per-cell next-step table per field rebuilt in the topology commit; a separate LEAVE/UNLOAD steer cadence), then a WASM prototype of decision and movement only if they fall short (ADR-008 §h). The CI 25 ms gate stays. Runs after S-TER (both touch `ants.ts`) and before M4. Step A (lazy next-step cache) saved only ~0.18 ms and is parked unmerged on `lane/m3-speed-a`. **Step B done (2026-12-11, ADR-006 addendum "M3-SPEED-B as built"):** LEAVE/UNLOAD steer cadence of 4 ticks (`climate.nestFieldSteerCadenceTicks`), `bench-20k-nest` 10.4 -> 9.3 ms idle (about -1 to -1.6 ms paired), `bench-20k-living` pair delta +3.2 -> +2.8 ms, so the +1 ms half is still open (the next step is the WASM prototype or a decision on the target); the four M2 digests and the m2-nest golden save re-pinned, F12 0 in 20/20. Also report the `bench-20k-nest` vs `bench-20k-terrain` pair (garden soil costs ~+1.6 ms in a nest). Any hash move re-runs the M2 year gate, with the F12 rule of the ADR-006 "M2 exit re-review" addendum. **Step W, WASM (owner 2026-12-12 "build WASM"; ADR-013):** Rust `no_std` kernels over one arena shared with the TS sim (a fixed `WebAssembly.Memory`), TS kept as reference and fallback, a differential hash test on every pinned scenario, no hash moves, CSP `'wasm-unsafe-eval'`. Lanes W1a arena, W1b kernels package and toolchain, W1c client wiring (protocol 7), then W2 movement kernel as the gate (≥ 2× movement phase; it also takes the terrain movement cost ADR-012 left). Measured for ADR-013 on `bdc0038` with the X1 warm-up: nest 13.0-14.6 ms, living 11.7-12.8 ms, pair delta +2.99 ms, terrain Code +0.74 / Total +1.25 ms (the 9.3 ms of step B used a 150-tick warm-up). ADR-013 §3 shows no realistic port meets the +1 ms delta and 10 ms needs a near-full decision port, so W3 (forage decide) and W4 (scans) wait for an owner decision on the targets after W2 (ADR-013 §9). **Owner 2026-12-13 (ADR-013 addendum of that date): WASM stopped, JS only** (no Rust in the repo or CI, AssemblyScript declined, `_headers` unchanged; W1a to W4 not pursued). The +1 ms relative target is **dropped**; the living/nest pair delta is still reported in every speed lane. `bench-20k-nest` at most 10 ms (X1 rule) **stays as a goal for behaviour-preserving (hash-neutral) JS optimisation, not a gate**: tunnels and underground nests are core and are never simplified, reduced or switched off for speed, and the owner accepts their tick cost. The CI 25 ms gate stays the hard limit; the terrain miss stays accepted. JS leads by expected saving (measured cost): 1 `UndertakerSystem.#findCorpse` (1.9 ms on `bench-20k-terrain`, about 0 on nest), 2 nest forage steering in LEAVE/UNLOAD (0.95), 3 nest movement branch (about 0.7), 4 nurse room search and dig marking (0.44), 5 field chunks 22 vs 17 (0.27); expected total on nest 0.55 to 1.1 ms, so 10 ms needs the later layout, spatial-hash and interaction leads too. Leads 2 and 3 edit `ants.ts` and run one at a time; 1, 4 and 5 may run in parallel | developer |

Exit gate:
- **M3-SPEED (owner 2026-12-13):** CI 25 ms gate holds. `bench-20k-nest` at most 10 ms mean (idle, X1 rule) is a goal for hash-neutral JS work, not a gate: it never cuts or simplifies tunnels or nests. The +1 ms over `bench-20k-living` is dropped; the delta is reported.
- The food web stays within target bands for 10 game years headless, both without ants and with one colony.
- Energy ledger balances to rounding error over the same runs.
- Chunk unload and reload does not change species totals.

### M4 Rivals (5–7 weeks)

| WP | Scope | Owner |
| --- | --- | --- |
| M4.1 Colony identity | Scent vectors, contact comparison, per-colony pheromone sets, territory marks | developer |
| M4.2 Combat | Engagement lists, up to six holders, local-advantage factor, home-ground aggression, stings and repellents, injury | developer |
| M4.3 Escalation ladder | Encounter, contest, border, ritual display, battle, raid, elimination, orphaned colony | developer + game-designer |
| M4.4 AI policy controller | Rule set per species driving the same sliders and brushes as the player | developer |
| M4.5 Species data | Tetramorium caespitum, Lasius flavus, Myrmica rubra, each with sources | game-designer |
| M4.6 Statistical level of detail | Far colonies as a population model; re-expansion into agents | developer |
| M4.7 Fog of war and scouting | Reveal by sensing range, fade after a day, automatic pins, scout slider | developer + frontend-dev |
| M4.8 Balance harness | 1,000 headless AI-only gardens per night, survival curves per species, report | developer + devops |
| M4.9 UI | Rally and alarm brushes, risk policy, territory and danger overlays, edge alerts, far-zoom density view | frontend-dev + ui-designer |

Exit gate:
- AI-only gardens produce borders, battles and eliminations at the target rates set by game-designer.
- Battle outcomes follow the square law on open ground and the linear law in a one-cell tunnel (headless test).
- 20,000 ants in five colonies stay under 25 ms per tick; memory under 600 MB.

### M5 Humans and MVP (6–8 weeks)

| WP | Scope | Owner |
| --- | --- | --- |
| M5.1 House and patio | Indoor chunk set, cracks and door gaps, human food sources | developer + game-designer |
| M5.2 Humans | Daily and weekly routines, vibration and shadow warning, giant behaviour template, mower, hose, pets, child | developer |
| M5.3 Awareness | Meter per area, five response bands, trail wiping, sealing, bait, nest attack | developer |
| M5.4 Poison | Toxin load carried in the crop and spread by trophallaxis; detection alert | developer |
| M5.5 Relocation | Scout assessment, quorum, brood and queen transport | developer |
| M5.6 Reproduction and scoring | Gynes and males, flight-day conditions, fitness score, end states, queen-loss play | developer + game-designer |
| M5.7 Modes | Colony life; sandbox and observatory with god tools | frontend-dev |
| M5.8 Tutorial | Founding-phase onboarding, one lever at a time | game-designer + frontend-dev |
| M5.9 Field guide | Entry unlock events, sourced texts, book UI | game-designer + frontend-dev |
| M5.10 Art pass | Direction from D2, ant and animal sprites, three zoom levels | illustrator + ui-designer |
| M5.11 Audio | Ambient beds driven by sim state | sound-designer |
| M5.12 Access and input | Key remapping, colour-blind palettes, UI scale 80–150 %, touch controls for tablets | frontend-dev + mobile-developer |
| M5.13 Offline and release | Service worker, installable PWA, hashed assets, load under 15 MB, save migrations, privacy page | devops + frontend-dev |
| M5.14 Data review | Every number in data files has a source; myrmecologist review requested | game-designer |

Exit gate:
- A new player can go from founding to a nuptial flight in colony-life mode without reading documentation.
- All earlier gates still pass; first load is 15 MB or less and playable in under 5 s.
- Full UI pass by `tester-ui` on desktop and tablet sizes.

## 7. Parallel lanes

From M1 onward three lanes can run at once, because `protocol` and `data` are the only shared surfaces:

1. **Sim lane** (`developer`): systems in `packages/sim`, tested headless.
2. **Client lane** (`frontend-dev`, `ui-designer`, `illustrator`): `render`, `ui` and `app`, developed against recorded snapshots so it does not wait for the sim.
3. **Content lane** (`game-designer`): data files, sources, balance targets and field-guide text.

Changes to `protocol` or to a schema in `data` go through `architect` first. Each lane works in its own worktree and is merged after `tester` or `tester-ui` and `code-reviewer` pass it.

## 8. Risks specific to implementation

| Risk | Signal | Response |
| --- | --- | --- |
| Tick budget missed | M0 benchmark over 10 ms, or M1 `bench-20k-living` over 10 ms mean at 20,000 ants on an idle machine (ADR-008 §h; X1 measured 14.08 ms on 2026-12-03, see the ADR-008 decision addendum) | Move fields and the agent step to Rust/WebAssembly behind the existing module boundary; lower the default ant cap |
| Replay hashes differ between browsers | Golden replay fails in CI | Bisect by per-system hash; the lint rules in section 4 should make this rare |
| Shortest-path test passes only at tuned values | Pass rate drops when seeds or distances change | Test over 20 seeds and three layouts from the start |
| Client lane blocked by sim changes | Snapshot layout changes weekly | Version the snapshot layout in `protocol`; keep recorded fixtures per version |
| Balance work never converges | Survival curves swing after each new system | Fix target bands per milestone; balance only at milestone ends |
| Scope growth in M5 | M5 exceeds 8 weeks | Cut order: relocation, child and pet events, tablet touch, audio layers beyond one bed |

## 9. After the MVP

The species releases are now planned by the roster in "Species roster" above (MS after M5, then
*Cataglyphis*, *Atta*, *Eciton*); the table below is the spec's original list for the other content.

| Release | Scope | New engine work |
| --- | --- | --- |
| 1.1 | Messor and Camponotus playable, thief ants, scenarios, lineage mode | Distinct major castes, seed stores, wood nesting, scenario scripting, burrower template |
| 1.2 | Formica group, slave raiding, social parasites, daily garden | Many-queen colonies, scent imprinting, spray weapon, leaderboard backend and accounts |
| 1.3 | Supercolony and pharaoh ant, forest-edge map | Shared scent across nests, colony budding |
| 2.0 | Multiplayer gardens | `packages/server`, state streaming per revealed area, server-side fog of war |

## 10. First week

1. Owner confirms D1.
2. `devops`: M0.1 bootstrap, including the spec export to `docs/spec.md`.
3. `architect`: ADRs 001 to 004.
4. `developer`: M0.3 kernel, starting with the state hash and replay test.
5. `frontend-dev`: M0.8 worker bridge against a stub sim that moves dots.
