# Spike: two nests of one colony (ADR-009 section 9, risk 1)

Throwaway branch `spike/two-nest` (cut from main at 314be6d, never merged, never pushed, deleted
after this note). This file is the only thing that leaves it. Date 2026-11-28.

## Verdict in one paragraph

- **Cost gate (<= +0.5 ms mean at 20,000 adults): met.** Per-nest indexing is not measurable on
  the tick. Paired two-nest minus one-nest, same process, same total population: the whole tick
  is *lower* in all four runs (-24 to -166 ms at 4 to 12 times the idle cost), and the phases that
  carry the new indexing (colony census, physiology/queen, sensing, intents) add up to
  -0.85 .. +0.53 ms scaled to an idle host with a standard error of about 0.2 ms per run. The
  one-nest spike kernel costs the same as pristine main (28.2 ms against 28.4 ms in the quietest
  paired round).
- **Behaviour gate (B1-B5 inside the wide band): not judgeable yet, and no reason to believe it
  is met.** At 314be6d the one-nest baseline is itself far outside the band (B1 about 20 game days
  against 5.5-12; nobody reaches 1,000 workers in 30 days), because the balance lane is not
  merged. Relative to the one-nest run the two-nest variant is worse: with the shipped founder
  totals split over two nests it is extinct in 3 of 6 seeds (a fourth ends at 4 workers) and never reaches 100 workers,
  against 2 of 6 at 2 workers and 2 of 6 reaching 100 for one nest with one queen. The cause is not separated (see
  section 3). The behaviour check must be re-run on the balanced data before S-A merges.

## 1. What was built (minimal, not shippable)

Everything below is on the spike branch only.

| Change | How |
| --- | --- |
| Nest of an entity | scratch `NestTable.homeNest` (Uint8Array, capacity long), written in the one `ants.onSpawn` hook from `nestOfLayer(layer)`. Eclosion and death keep the slot, so it stays right. Stand-in for the ADR-009 `nest` column. Not hashed. |
| Nests | `loadLiving` makes one nest per entrance of a colony. The two-nest harness gives colony 0 two entrances 40 cm apart. Founders of the runtime are per nest. |
| Census | rows `colonyCount + nest` after the colony rows; the pass counts into the nest row, then a rollup adds nest rows into the colony row (queen age: maximum). Aggregates and `fm colony` still read colony rows and are unchanged. |
| Stimuli | `AllocationState` window sums (`acc`), `stimulus`, `bufferNg` per nest; policy and bias stay per colony; trail weights stay per colony, from the largest sugar and prey need of the colony's nests. |
| Stores, targets | stores were already per nest (`NestTable.storeSugar/storePrey`); store withdrawals use the ant's layer. |
| Queens | `ColonyLedger` split: per colony (state, id, lost tick, egg/eclosion/cannibal counters), per nest (rates, satiety EMAs, famine, workers, queens). Queen slots per nest in ascending slot order (`MAX_QUEENS_PER_NEST` 8). Pooled laying per nest: `target = min(eggMax q, eggBase q + eggsPerWorker workers_in_nest)`, one satiety per nest from the pooled protein and sugar, each queen lays from her own accumulator and her own protein buffer. Nurses feed the hungriest queen of the nest. |
| Famine, cannibalism | per nest (`updateFamine(nest)`, victims and stall scan filtered by `homeNest`). |
| Surface ants | `#crossHome` and the undertaker's midden walk use the ant's own nest instead of `nestOfColony`. |

Harness: `packages/tools/src/spike-two-nest.ts` (a copy of the `troph-bench` living setup:
`m1-colony` with a chamber of about one cm2 per worker, 20,000 workers and 20,000 brood in thirds,
4 queens per nest, capacity 32,000+; the two-nest arm splits workers, brood and chamber area
evenly, so density per nest is the same). `bench-20k-living` does not exist on main, so this is the
equivalent. `bench-spike-two-nest.ts` runs arm A (one nest) and arm B (two nests) in the same
process in alternating 50-tick blocks (ABBA order), 20 blocks per arm = 1,000 timed ticks each,
after a warm-up of 800 ticks (1,500 in run F).

## 2. Cost

### 2.1 Paired A/B in one process (B = two nests, A = one nest, both 20,000 adults)

Run F seeds the stores (nurses and foragers work: heavy). Runs Q1-Q3 leave the stores empty like
`troph-bench`. Load is the 1/5/15-minute load average (8 cores) at the start of the run; the host
was shared with other lanes, so the `sensing` phase (0.7 ms on an idle host in ADR-008 h) is the
yardstick: factor = sensing / 0.7.

| Run | Load at start | Load factor | Tick mean A / B (ms) | Tick p95 A / B (ms) | Paired B-A, whole tick (ms) | Paired B-A, all phases except `decision` (ms, se) | Same scaled to idle |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F (seeded) | 27.4 24.6 21.5 | 8.7 | 492.8 / 327.0 | 943 / 631 | -165.7 (se 24.0) | -0.90 (1.41) | -0.10 (0.16) |
| Q1 | 24.0 26.0 25.5 | 11.0 | 331.4 / 281.6 | 610 / 521 | -49.9 (13.0) | +5.83 (1.83) | +0.53 (0.17) |
| Q2 | 31.9 30.5 28.0 | 8.3 | 219.4 / 186.1 | 426 / 342 | -33.3 (8.2) | +0.15 (1.32) | +0.02 (0.16) |
| Q3 | 19.5 24.0 26.1 (fell to 9.6) | 3.8 | 89.7 / 65.8 | 215 / 141 | -23.9 (7.3) | -3.22 (1.04) | -0.85 (0.28) |

Per-phase means (ms per tick), runs Q1 and Q3, paired B-A in brackets (se). Colony phase = the
census with its rollup; physiology holds the queen system.

| Phase | Q1 A | Q1 B | Q3 A | Q3 B |
| --- | --- | --- | --- | --- |
| intents | 3.53 | 3.71 | 1.14 | 1.02 |
| fields | 3.43 | 3.34 | 1.17 | 0.94 |
| sensing | 7.71 | 8.70 (+1.0) | 2.64 | 2.29 |
| decision | 252.4 | 196.7 (-55.7) | 64.7 | 44.2 (-20.6) |
| movement | 19.4 | 20.1 | 6.00 | 5.26 |
| interactions | 27.4 | 29.8 (+2.4) | 8.28 | 7.32 |
| physiology | 15.3 | 16.7 (+1.5) | 4.95 | 4.16 |
| colony | 1.665 | 1.820 (+0.16, se 0.28) | 0.497 | 0.499 (+0.002, se 0.05) |

Colony-phase paired difference over the four runs: +0.096, +0.156, +0.043, +0.002 ms at load, so
about +0.01 ms on an idle host. That is the census with its extra rows and rollup, the only place
a new loop was added.

Not recorded: per-phase p95 (only per-block phase means and whole-tick p95 were kept).

### 2.2 Separate processes, run concurrently (so they see the same load)

Three rounds of base (pristine main 314be6d, one queen) / spike one nest / spike two nests, same
20,000 + 20,000 setup, 100 ticks after 800 warm-up, tick mean in ms:

| Round | Pristine main | Spike, 1 nest | Spike, 2 nests |
| --- | --- | --- | --- |
| 1 | 39.2 | 33.3 | 80.0 (scheduling noise) |
| 2 | 63.7 | 75.7 | 51.6 |
| 3 (load factor 2) | 28.4 | 28.2 | 25.0 |

Only round 3 was quiet enough to read. Scaled to idle (tick / sensing x 0.7) the whole tick of the
20k + 20k colony is about 13 ms on this machine for pristine and for one nest, about 12 ms for two
nests, so the ADR-008 h budget of 10 ms mean at 20,000 adults is not met by main itself on this
setup (not this spike's question; the balance lane's `bench-20k-living` will say).

### 2.3 Reading the numbers (caveats)

- Two nests are cheaper because the work that dominates the tick (`decision`: nurses, foragers
  and idle workers scanning the 3 x 3 hash buckets) is local to a nest and superlinear in its
  crowd, and the harness splits the same population into two half-size chambers. The gate
  compares the *indexing* cost, so the honest figure is the phases that carry it (table above):
  within +-0.5 ms of zero, the sign changing between runs.
- In-process runs show `decision` 3-5 times higher than the standalone runs of 2.2 (same
  build, same load factor). I could not explain it (two 20k sims in one V8 isolate, alternating).
  It inflates absolute numbers but not the pairing; 2.2 agrees on the sign and size of the
  difference (two nests 5-12 % cheaper, one nest equal to main).
- Load was 10-30 on 8 cores; only Q3 started under 20. No run is an idle-host figure. Re-measure
  the real S-A kernel with `bench-20k-living` on a quiet machine.
- The allocation probe and the golden were not run on the spike (hash words changed on purpose;
  83 existing sim unit tests that build ants by hand fail on the branch only because they do not
  set `homeNest`). The new tick code allocates nothing (`QueenSystem` grows its scratch once on its
  first run; S-A moves that into columns anyway).

## 3. Behaviour: `fm colony` B1-B5

What ran: `m1-colony` variants through `measureSeed` (the `fm colony` measurement, aggregates every
100 ticks), 30 game days, events off, seeds 1-6. Shipped founder totals (10 workers, 25 brood)
split evenly over the nests.

| Arm | Setup | Workers at day 30 (seeds 1-6) | B1 reached (days) |
| --- | --- | --- | --- |
| main 314be6d, `fm colony m1-colony`, seeds 1-3 | 1 nest, 1 queen, shipped | 0, 29, 136 | 1 of 3 (19.8) |
| X | spike kernel, 1 nest, 1 queen | 157, 2, 38, 16, 2, 128 | 2 of 6 (19.2, 23.6) |
| Y | spike kernel, 1 nest, 2 queens pooled | 237, 386, 0, 121, 0, 246 | 4 of 6 (14.8, 15.0, 16.3, 18.0) |
| Z | spike kernel, 2 nests, 1 queen each | 0, 4, 16, 0, 0, 85 | 0 of 6 |

B2, B3, B5-B8 and B10 need 1,000 workers: no arm reaches them in 30 days (main included), so they
are n/a everywhere; B4 (idle share at 300 workers) has one value (Y, 0.32). The one-nest baseline
is outside the wide band for B1 (5.5-12) in every arm. So the gate cannot be read as "inside the
band"; compared relative to the one-nest run:

- X against main: same spread (the spike kernel keeps the one-nest behaviour; hash differs by
  layout, as expected).
- Z is clearly worse than Y (the fair control, two queens either way): none of six reaches 100
  workers, median 2 against 179.

Founder-rich check (200 workers + 150 brood, 20 game days, seeds 1-2, workers at day 10 / 20):
X 149, 186 / 180, 181; Y 126, 115 / 210, 126; Z 161, 120 / 141, 89. All three arms sit at 100-200
workers (the unbalanced baseline stalls there), Z about 30 % lower at day 20, two seeds only.

Likely contributors, not separated: five founders per nest (per-nest stimuli of a tiny nest are
noisy; ADR-009 section 9 response "per-nest stimuli only for nests with >= 1 % of the colony" would
apply), two chambers each with a crowd of five (nurse and queen contacts drop), and the
forager-room term working per nest. A cleaner test needs the balance lane's data: re-run
`fm colony m1-colony` and a two-nest variant with >= 20 seeds, after the balance lane merges and
before S-A merges.

## 4. Notes for lane S-A

**Data structures that should change**

1. A real `nest` column (u8, 255 = none) set by `ants.spawn` itself from the layer, not by a
   hook. The spike relied on `onSpawn`; every unit test that spawns by hand then has a stale
   nest. Eclosion happens in place, so the column survives it. Surface code needs it (the
   returning forager, the undertaker's midden); nest code can derive it from the layer.
2. Census with nest rows plus a colony rollup: free (+0.01 ms) and leaves aggregates, `fm colony`
   and the panel on colony rows. Rollup rule per word: sum, except queen age (max) and anything
   that is a level not a count. The `TARGET_*` words are per colony, from the rolled-up row.
3. Allocation window sums, stimuli, sugar buffer per nest; policy, bias and trail weights per
   colony. Decide the trail weight rule: ADR-009 says "built from the colony's summed needs", the
   spike used the largest need over the nests (commutative, so order-free); summing is also order
   free, pick one and test it.
4. Split `ColonyLedger` into per-colony and per-nest arrays (list in section 1). Queen output
   counters stay per colony; satiety, rates, famine, workers, queens per nest. Do not key
   anything per nest by `colony`, there are nine call sites of `nestOfColony`: `ants.ts`
   `#crossHome`, `undertaker.ts` three, `brood.ts` two (famine), `allocation.ts` window close,
   `colony.ts` famine loop. They all have the ant, so use its nest.
5. Per-queen laying accumulator and the queen slots must be in the hash: the spike kept them as
   scratch. Put the accumulator in `broodProgress` + `taskTimer` as ADR-009 3.2 says and write
   `queenSlots` in the NESTS section. Slots are rebuilt every `physiologyPeriodTicks` by an
   ascending scan, so the order is deterministic; a queen beyond slot 8 is ignored (decide: refuse
   to lay more queens, do not silently drop).

**Pitfalls found**

- `createScenarioSim` sized the spawn queue from one nest's founders; with two nests half the
  founders were silently rejected (`spawnsRejected`) and the run looked fine. Size it from all
  nests, and assert `spawnsRejected === 0` in the loader test.
- `livingColonySection.wordCount()` must change with the new words; `Sim.hash` throws on the first
  checkpoint if declared and written words differ. A unit test that crosses one
  checkpoint with two nests catches it (the spike has one).
- `queenSlot` (the queen nurses feed) can be stale after a death: the nurse already checks kind,
  flags and layer, keep all three, the layer check is what stops a queen of another nest being fed.
- Hash order: nest rows must be written by ascending index and never compacted (S-B abandons a
  nest with `active = 0`); the spike's rollup and the pooled satiety use integer sums only, so
  order does not matter, but anything that picks "the first" nest or queen must use slot or index
  order, never object iteration. Random draws are keyed by (tick, id), so adding a nest does not
  shift another ant's draws; the founder ordinal `ord` in `spawnFounders` runs over nests in index
  order, which keeps nest 0 identical to today.
- Famine cannibalism and the stall scan are O(high-water mark) per nest per window (they only run
  when the prey store is at or under the start level). At 16 nests that is 16 scans; fold the
  stalled flag and the victim candidates into the census pass if it shows up.
- Per-nest stimuli of small nests are noisy (section 3); build the 1 % fallback from the start and
  test a 5 % bud (risk 2).
- Pooled laying with several queens: the cap scales with `q` (`eggMax q`). With 4 queens and 20,000
  workers the cap binds, so laying then follows queens, not workers; ADR-009 3.2 says the opposite
  ("workers limit brood care"). Check the intended cap with the game designer before locking the
  tuning.
- `fm colony` and the aggregates read nest 0's stimulus words; the panel needs a per-nest block.
- The `hash-coverage` test and the golden change by layout; report old and new hash in the commit.

**Method for the next measurement**: keep the A/B pair in one process but add a third separate
process run of the same build as a cross-check (the in-process `decision` inflation of 2.3), keep
the load average and the `sensing` yardstick in the report, and record per-phase p95.
