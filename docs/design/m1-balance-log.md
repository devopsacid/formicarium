# M1 balance log (M1.9)

Every tuning or scenario-data change of the balance pass, in order: parameter, old to new, why,
effect measured. Measurements are `pnpm fm colony m1-colony --seeds N --days D --jobs 8`
(`fm colony` runs one child process per seed) on a loaded shared host, so only the sim numbers
(workers, shares, days) mean anything, never wall-clock time. Behaviour changes that the data
alone could not fix are in the second table.

Baseline (main at ef99b4b, 20 seeds, 40 game days): 3 colonies dead before day 40, median 100
workers at 19.9 gd (B1 target 6.5-10.5), nobody at 1,000 workers (B2), workers in the last game
day 213 (B10 target 1,300-2,300), B4 idle share 0.36 on the 7 seeds that reached 300 workers.

## Data changes

| Parameter | Old to new | Why | Effect |
| --- | --- | --- | --- |
| living scenarios, sugar piles (`scenarios-living.json`) | 60-150 cm out, radius 8 cm to 35-60 cm out, radius 15 cm | A 10-ant colony finds an 8 cm pile by random search in a 600 cm arena too rarely (about 0.1 finds per trip at 100 cm); seeds died before the first delivery | 12 gd, 6 seeds: workers 65-194 (was 10-60) |
| living scenarios, prey patches | 90-150 cm out, radius 8 cm to 50-65 cm out, radius 40 cm | Prey was the limiting nutrient (sugar:prey 5-20:1 by mass); a patch is a cluster of items, so a large radius stands for many items | prey loads 3x |
| `colony.millProb` | 0.1 (unused) to 0.1 (used by IDLE MILL) | first use | no measurable change in growth (a 20,000-ant bench with `millProb` 0 and 0.1 ticks the same) |
| `colony.millStopProb` (new) | - to 0.05 | a milling ant walks about 20 s | |
| `colony.millSpeedFraction` (new) | - to 0.4 | slow walk, 1.2 cm/s | |
| `colony.idleFeedBelowFillFraction` (new) | - to 0.2 | IDLE FEED when the crop is under a fifth full (and reserve under the refill threshold) | |
| `colony.storeReachCm` (new) | - to 12 | store reach gate: the teleport drink only within 12 cm of the store zone (at 6 cm nurses and undertakers beyond reach starved: 16 gd, 4 seeds, 600 workers against 750 without the gate) | 16 gd: about 650 workers |
| `colony.scoutExitProb` (new) | - to 0.15 | 15 % of the foragers that leave with a trail in reach scout | |
| `colony.scoutIgnoreTrailS` (new) | - to 300 | a scout ignores trails for 5 min, enough to leave the trail corridor | |

## Behaviour changes (code)

| Change | Why | Effect |
| --- | --- | --- |
| IDLE MILL and FEED (`idle.ts`) | ADR-008 e.4 step 3 and a.6 never existed in code: idle ants stood where their last task ended, so trophallaxis had no contacts to spread food and drinking was a teleport | idle ants mix; hungry ants walk to the store zone |
| `storeReachGate` on (physiology, workers only, queen exempt) | food has to travel (spec section 6) | a queen far from the store starved by day 3 until she was exempted (she is fed by workers, which the model stands in for) |
| Scouts (`ants.ts #exitDecision`) | after the first sugar delivery every forager follows the sugar trail and prey is never found | prey loads 1 per day to 5-20 per day |
| Pile pickup by absolute need (`pickupNeedQ8`, floor `trailNeedFloorQ8`) | the forager took whatever pile it met; sugar was delivered at 4 times the demand while larvae starved | refused piles are ignored for the rest of the search |
| Famine ends when no larva is left and the store holds a portion (`brood.ts`) | the flag cleared only at 20 portions and kept the queen unfed (the larvae come first) while no larva existed: 10 days without eggs | small colonies no longer stall |
| Nurse target search every 5th tick, bounded by entries looked at (`nurse.ts`) | the search was 37 % of the CPU of `bench-20k-living` (every seeking nurse, every tick, through a chamber that is mostly workers) | 56.5 ms mean tick to 18.7 ms |
| `fm colony` counts a seed that never reaches 100 or 1,000 workers as a miss (`reachByDays`) | the judge skipped them, so B2 passed on the 15 seeds that got there | B2 honest |

## More data changes, in the order they were made

| Parameter | Old to new | Why | Effect |
| --- | --- | --- | --- |
| `colony.loadMultiplier.sugarRatio` | 1 to 2 | N5.2 leaves k to the balance pass (1 to 120); fewer, heavier trips cut the outside deaths and the forager share | 16 gd, 6 seeds: 370-425 workers (was about 250), spread 12 % (was 60 %) |
| `colony.loadMultiplier.preyRatio` | 1 to 3 | same; prey is one item of 100 ug, a patch yields several | sugar:prey by mass 5-20:1 to 4.9:1 (target 1.2-2.2) |
| species `foragerHazardPerRealDay` | 0.02 to 0.005 (range floor of the numbers file) | the life-history conversion makes 0.02 a 26 % chance per game day outside; a game forager is outside all day, a real one a fraction of it, so the real daily figure overstates it. With 55 % of the workers outside the colony lost 13 % of its workers per game day, and growth was 19 % | 24 gd, 6 seeds, hazard / 4: 717-1,178 workers (470-780 before). B2 median 20.1 gd |
| `colony.forageShareFloorQ8` | 153 to 89 (0.6 to 0.35) | pool of workers that may forage; the stimulus loop closes on it | at 0.6 the forager share at 1,000 was 0.55 (B5 band 0.15-0.30), now 0.50: still the main gap, see below |

## Result (20 seeds, 40 game days, `fm colony m1-colony --seeds 20 --days 40 --jobs 8`)

Before (main at ef99b4b), after (this branch, final data):

| Id | Band | Before (median) | After (median) | After, in wide band |
| --- | --- | --- | --- | --- |
| B1 100 workers (gd) | 6.5-10.5 | 19.9, 14 of 20 seeds got there | 7.3 | 20/20 pass |
| B2 1,000 workers (gd) | 17-25 | nobody | 20.1 | 17/20 (needs 18) FAIL |
| B3 doubling 100 to 1,000 (gd) | 3.0-4.6 | n/a | 3.8 | 16/20 FAIL |
| B4 idle share | 0.30-0.45 | 0.36 (7 seeds) | 0.48 | 15/20 FAIL |
| B5 forager share at 1,000 | 0.15-0.30 | n/a | 0.50 | 0/20 FAIL |
| B6 brood : worker at 1,000 | 1.0-1.6 | n/a | 0.41 | 0/20 FAIL |
| B7 egg / larva / pupa shares | 0.34 / 0.38 / 0.27 | n/a | 0.27 / 0.35 / 0.46 | 10, 12, 2 of 20 |
| B8 sugar : prey by mass | 1.2-2.2 | n/a | 4.9 | 0/20 FAIL |
| B9 trophallaxis spread | >= 0.5 | n/a | not measured (no `fm` harness for it) | |
| B10 workers in the last game day | 1,300-2,300 | 213, 3 colonies dead | 578 | 0/20 FAIL |

Workers at day 40 before: 0 to 448; after: 466 to 707, no colony dead.

Cut scenarios (8 seeds, 38 game days; the event fires at 1,000 workers, so seeds that never get there
are not measured):

| Id | Band | Result |
| --- | --- | --- |
| S1 first starvation death | t 0.5-2.5 | 0.10 FAIL (background starvation of about 4 % of the workers per game day: the first death is not the cut's) |
| S2 surface share of starvation deaths | >= 0.5 | 0.52 pass |
| S3 workers alive t = 5, t = 9 | <= 0.5, <= 0.1 | 0.002, 0 pass |
| S4 eclosions t = 0-2 | >= 0.7 | 1.05 pass |
| P1 lay rate at t = 1 | <= 0.2 | 0.34 FAIL |
| P2 eclosions t = 2-3, 4.5-5.5 | < 0.1, <= 0.02 | 0, 0 pass |
| P3 brood at t = 2 | <= 0.5 | 0.68 FAIL |
| P4a starvation deaths / workers t = 0-5 | < 0.01 | 0.73 FAIL |
| Q1 eggs after the removal | 0 | 0 pass |
| Q2 last eclosion | <= 4.05 | 3.78 pass |
| Q3 workers at t = 10 vs peak | 0.5-0.8 | 0.54 pass |
| Q4 orphan flag | <= 0.5 | 0.42 pass |

The cut scenarios fire at `whenWorkersAtLeastCount: 1000`. B2 is not met by every seed, so a seed that
stays under 1,000 workers is not measured. A fixed-day fallback is not possible with the current
schema (an event has exactly one trigger); if B2 stays out of reach, switch the three events to
`atGameDays: 25` (documented here; one data edit).

## Bands not met, and the design change each needs

1. **B5, B4, B6-B8, B10 (the plateau at about 600 workers and the half of the colony outside).**
   Measured: at 600-700 workers the colony loses 100 foragers per game day to the outside hazard
   and the queen lays 140 eggs per game day against a target of 390 (satiety 0.36). Two causes, both
   structural:
   - *Queen feeding is limited to one nurse at a time.* A claim on the queen is exclusive (`nurse.ts`
     `#claimedByOther`, one `taskTarget` column), so she gets at most one 10 ug portion per
     fetch-walk-bout cycle of about 16 s: about 45 portions (450 ug) per game day, against the 1.2 mg
     per game day her target rate needs at 700 workers. Raising the portion to 30 ug (data) did not
     help: brood and workers fell, because the larvae take the same portion. **Proposed design change:**
     allow several nurses to feed the queen at once (a per-queen counter of feeding nurses instead of
     the claim), or let a nurse carry `n` portions to her when the buffer is below half.
   - *Foragers are half the colony.* The need-weighted trail and the pile pickup by need have fixed
     the sugar over-collection (stores of 60 mg, 5x the demand) but foragers still return empty from
     prey searches when the prey need is high and the patch is empty or far. **Proposed design change:**
     a forager that has returned empty twice in a row on prey should switch to the other nutrient or
     rest (a per-ant give-up counter), and the FORAGE stimulus should be capped by the prey that the
     colony can actually deliver (recent prey deliveries per window).
2. **P1, P3, P4a (protein cut).** After the cut every old worker answers the prey need and goes
   searching an empty patch; the sugar flow drops to 0 within 2 game days (store 22 mg to 0) and
   70 % of the workers starve in the next 5. The same give-up rule as above fixes it: a forager whose
   nutrient is gone returns to the other one. P1 (0.34 against 0.2) and P3 (0.68 against 0.5) are close
   and follow from the queen buffer size (`queenLayingSatietyWindowGameDays`) and the larvae eaten
   (`cannibalPerEvalCount`): both are data and can be tuned once P4a no longer kills the colony.
3. **S1.** The first starvation death is at t = 0.1 because about 4 % of the workers starve per game day
   in a fed colony (foragers that run dry outside and ants beyond the store reach). Fix by the
   same forager give-up rule and by letting a returning forager drink at the entrance; then S1 is
   measured from the cut. `fm colony` reports the first death after the cut, not after the
   background level, and the band is the owner's, so it was left alone.
4. **B9** needs the harness of S2-D (`troph-bench.ts`) wired into `fm colony`; it is not measured
   here.


# M1 colony fix pass (lane M1-COLONY-FIX, main at 8f59abc)

Every change of this pass in the order it was made, with the measured effect. Measurements are
`fm colony` (one child process per seed, at most 6 jobs) on a host with a load average of 7 to 27, so
only sim numbers mean anything. Quick checks were 3 seeds with a diagnostic harness that prints the
colony every 2 game days (workers, tasks, brood by stage, loads, stores, deaths).

## Rule changes (code)

| Step | Change | Why | Measured effect |
| --- | --- | --- | --- |
| 1 | Queen feeding: no exclusive claim on the queen. Any number of nurses walk to her while her buffer is under half (`nurse.ts`); the buffer cap comes from the new `queenBufferCapNg` in `queen.ts` (the nurse code no longer repeats the formula). The queen's `taskTarget` is never written. A nurse that arrives when she is full keeps the portion for a larva. | one fetch-walk-bout cycle per queen fed about 45 portions per game day, against 1.2 mg needed at 700 workers | 6 seeds, 24 gd: lay rate 270 eggs per gd at 550 workers (was 133 at 700); brood 340-1,000 (was 250); workers 295-601 (was 497-894). More eggs, fewer workers: the eggs are cheap, the larvae are not, and the nurses went to the queen first. The gain showed only after steps 5-9 |
| 2 | Forager give-up (a): a forager back from a trip without a load rests with extra probability `colony.forageEmptyQuitProb` (0.5), on top of `forageQuitPerTripProb` | search that finds nothing should not repeat at full strength. There is no per-ant streak counter: a hashed column would change the layout and the golden hash; the draw has the same expected effect (two empty trips in a row rest 75 %) | 24 gd, 6 seeds: median workers 390 before and after; it only pays together with the later steps |
| 2 | Forager give-up (b): the FORAGE stimulus of each nutrient is capped by the share of recent trips that delivered it (`forageTripCapQ8`; averages of sugar loads, prey loads and empty returns, Q16, window `forageTripWindowGameDays` 0.25; full at `forageTripProductiveFractionQ8` 128, floor `forageGiveUpFloorQ8` 24) | a shortage that cannot be met (empty patch) must not keep the colony outside | first version averaged in Q8 and never left 0 (the at-least-one-step rule of `emaStep`); fixed in Q16. Effect on its own small: the controller is not what keeps half the colony outside, see step 8 |
| 2 | A returning forager drinks at the entrance (all trips, not only on leaving) | background starvation of 4 % per game day in a fed colony | in a 300-worker fed colony starvation went from 14-17 per gd to 3-14 (it is dominated by the nurses, see below) |
| 5 | A nurse seeking a larva with no target is evaluable while it carries a portion; quitting returns the portion (`allocation.ts`) | nurses were 50 % of the colony at 360 hungry larvae: quit only when empty-handed, and a seek lasts a minute | no change on its own (nurses 405 of 740 workers before and after); the nurse count fell only with `larvaePerNurseCount` 12 |
| 7 | `forageShareCapQ8`: the forager pool is at most this share of the colony (`forageRoomQ8` fifth argument) | `room` closed at the pool of all old workers, so 45-50 % of the colony was outside (B5) | forager share at 1,000 workers 0.45 to 0.18 |
| 8 | `colony.forageSearchMaxS` (new, living colonies only): a forager gives up a search after 150 s (the toy keeps `ant.searchMaxS` 900 s) | 134 of 165 foragers were in SEARCH, 6 in FOLLOW, 4 carrying: a trip of up to 15 minutes searching with the crop full (CARRY cost 5x) and 25 % of the trips delivering. Cutting it to 150 s gives 560-790 sugar loads per gd at 1,100 workers (was 250-380) | workers at gd 22: 1,100-1,170 (was 800-960) |
| 3 | `FAMINE_CLEAR_PORTIONS` and `ORPHAN_AFTER_TICKS` move to tuning: `colony.famineClearPortionsCount` 20, `colony.orphanAfterSec` 300 (validators in the schema; the loader rejects 0 portions and a delay under one tick). No behaviour change | owner request | hash unchanged by the move |

## Data changes

| Parameter | Old to new | Why | Effect |
| --- | --- | --- | --- |
| L. niger revision R.1-R.3 (own commit): `freshMassMg` 1 to 1.54, rest 20 to 28 ug/day, crop 100 to 150, reserve 10 to 15, loads 100 to 150, lifespan 500 to 434 d, jitter 0.2 to 0.3, `proteinPerWorker` 1000 to 1540, larva sugar 500 to 770; `larvaFeedPortionUgPrey` 10 to 15, `larvaSugarPortionUgSugar` 5 to 8, `budget.avgMetabolism` 35 to 49; sources `seifert2017`, `kramer2016`, `anage2017`, `bwars2026a`; scenario piles x1.5 (`m1-colony` and the three cut scenarios; `m1-colony-lean` one third of that; the 20k bench unchanged) | docs/design/m1-colony-numbers.md Revision 2026-11-28 | `fm budget`: OK for every scenario (1,000 workers: 72 mg sugar and 48 mg prey per game day needed against 112 and 68 supplied). 24 gd, 3 seeds: 1,100-1,170 workers at gd 22 once steps 7-8 were in; before them the colony still peaked near 800 and crashed |
| `colony.larvaePerNurseCount` | 4 to 12 | with the threshold model the nurse count settles where the stimulus equals the median threshold, so N is about 5 H / L (H hungry larvae): one nurse per 4 larvae needs L about 16-20. At L = 4 the nurses were 405 of 740 workers | nurses 405 of 740 to 200-350 of 1,000; 3 seeds, 26 gd: 900-1,000 workers at gd 22-26 |
| `colony.forageShareCapQ8` | (new) 255 (off) to 77 (0.30) | see step 7 | B5 0.18 |
| `colony.forageSearchMaxS` | (new) 150 | see step 8 | see step 8 |
| scenario sugar piles, stock / cap / renewal | R.3 values (75 mg, 37.5 mg per gd) to x2 (150 mg, 75 mg per gd) | the colony crashed at 900-1,100 workers in every variant: sugar store 60-110 mg to 0 in 2-4 game days, then 300-500 starvation deaths per gd. Measured at 19 gd (717 workers): the mean activity factor is 3.8 (foragers all 5x because their crop is above 60 %, nurses 5x with a portion, 177 of 717 idle), the budget assumes 1.75; the colony burns about 190 ug per worker per game day, 2.6 times the budget, so the supply the numbers file derives (R15) holds only to about 900 workers. Piles x2.5 over R.3: no crash, 2,750 workers at gd 36 (over the B10 band); x1.8: about 1,700 and oscillating; x1.5: crash at 800 | with x2: median 1,589 workers at gd 40, 5 of 20 seeds still crash (see result) |

Prey supply was not raised: the prey store was 20-80 mg while 1,000-2,500 larvae were hungry, so the
limit on protein is the nurses and the stalled larvae, not the patches.


## Result (20 seeds, 40 game days, `fm colony m1-colony --seeds 20 --days 40 --jobs 6`)

Before (main at 8f59abc), after (final data, 112 min on a host with load 20-27):

| Id | Band | Before (median) | After (median) | After, in wide band |
| --- | --- | --- | --- | --- |
| B1 100 workers (gd) | 6.5-10.5 | 7.3 | 8.8 | 20/20 pass |
| B2 1,000 workers (gd) | 17-25 | 20.1 (17/20) | 21.0 | 20/20 pass |
| B3 doubling (gd) | 3.0-4.6 | 3.8 (16/20) | 3.65 | 20/20 pass |
| B4 idle share | 0.30-0.45 | 0.48 | 0.43 | 18/20 pass |
| B5 forager share at 1,000 | 0.15-0.30 | 0.50 | 0.18 | 18/20 pass |
| B6 brood : worker | 1.0-1.6 | 0.41 | 1.94 | 1/20 FAIL (now too high) |
| B7 egg / larva / pupa | 0.34 / 0.38 / 0.27 | 0.27 / 0.35 / 0.46 | 0.23 / 0.63 / 0.14 | 1, 0, 0 of 20 FAIL |
| B8 sugar : prey by mass | 1.2-2.2 | 4.9 | 3.5 | 0/20 FAIL |
| B10 workers, last gd | 1,300-2,300 | 578 | 1,589 | 15/20 (needs 18) FAIL |

Workers at day 40: 1,495-1,675 in 15 seeds; 518-563 in seeds 7, 9, 11, 14, 20 (those colonies crashed once
their sugar store emptied, then regrew).

Cut scenarios (8 seeds, 32 game days, event at 1,000 workers; the B rows of these runs are read at the
event tick and are not the gate):

| Id | Band | Before | After |
| --- | --- | --- | --- |
| S1 first starvation death | t 0.5-2.5 | 0.10 | 0.11 FAIL |
| S2 surface share of starvation deaths | >= 0.5 | 0.52 | 0.014 FAIL (the deaths are nurses inside, not foragers) |
| S3 workers alive t = 5, t = 9 | <= 0.5, <= 0.1 | pass | 0.009, 0.004 pass |
| S4 eclosions t = 0-2 | >= 0.7 | 1.05 | 1.18 pass |
| P1 lay rate at t = 1 | <= 0.2 | 0.34 | 0.2015 FAIL by 0.0015 (4/8 seeds) |
| P2 eclosions | < 0.1, <= 0.02 | pass | 0.018, 0 pass |
| P3 brood at t = 2 | <= 0.5 | 0.68 | 0.71 FAIL |
| P4a starvation deaths / workers t = 0-5 | < 0.01 | 0.73 | 0 pass |
| Q1 eggs after the removal | 0 | pass | 0 pass |
| Q2 last eclosion | <= 4.05 | 3.78 | 10.5 FAIL (6,000 hungry brood eclose slowly) |
| Q3 workers at t = 10 vs peak | 0.5-0.8 | 0.54 | 1.00 FAIL (no worker dies in 10 gd: lifespan 434 d, 1,000 workers younger than 250 d) |
| Q4 orphan flag | <= 0.5 | 0.42 | 0.425 pass |

B2 is met by 20 of 20 seeds, so the cut events were not moved to `atGameDays: 25`.

## Bands not met, and why (numbers)

1. **B10 (5 of 20 seeds crash).** Every variant tried crashed once the colony passed 900-1,100 workers:
   the sugar store went from 60-110 mg to 0 in 2-4 game days and 300-500 workers per game day
   starved. The sim burns about 190 ug of sugar per worker per game day at that size (mean activity
   factor 3.8 measured at 717 workers: all foragers at 5x because the crop is above 60 %, 182 of 222
   nurses at 5x with a portion, 177 idle), where the budget assumes 1.75 (and `fm budget` shows 6.5 %
   foragers needed, 22 % outside). Data (sugar piles x2 over R.3) moved the cliff past 1,700 workers
   but five seeds still hit it. A fix needs a design change: either the activity-factor rule (the
   `crop > 60 % counts as carry` rule makes every forager and every portion-carrying nurse cost 5x),
   or a brake on laying/hatching when the stores are low. Not a data matter.
2. **B6, B7, B8 (brood bloat).** 1,000 workers carry 2,000-2,300 brood, 63 % larvae, most of them stalled
   (hungry larvae 1,100-2,400 while the prey store holds 20-80 mg): the limit on larval growth is
   nurse throughput (nurses deliver about 12-20 % of what their cycle time allows) and the prey
   need is damped by a store the nurses cannot empty, so foragers bring sugar : prey 3.5 : 1. Needs a
   nurse-throughput rule (e.g. several portions per trip, a smaller brood zone walk) or a prey need
   that counts stalled larvae against the store, not only the store.
3. **S1, S2.** The first starvation after a sugar cut is nurses beyond the store reach (they are 40 % of
   a 1,000 colony and carry no crop), so the first death is at t = 0.1 and none is a forager.
4. **P1, P3.** P1 is at the band (0.2015 against 0.2); P3 0.71 against 0.5 follows the brood size and
   `cannibalPerEvalCount`. Not tuned: each cut run costs about 40 minutes.
5. **Q2, Q3.** Regressions of the larger, longer-lived, hungrier colony; the queen-removed bands were
   met on the 600-worker plateau. Q3 needs mortality (the outside hazard acts on foragers only, 18 %
   of the colony): with the revised 434-day lifespan a 1,000-worker colony of mostly young workers
   loses almost nobody in 10 game days.
6. **B9** is still not measured by `fm colony`.

## Benchmark (`fm bench bench-20k-living --ants 20000 --ticks 200 --warmup 100`)

Load average 16-18 (other agents running; quiet-machine numbers are 2-3 times lower, the earlier
19 ms mean): tick mean 40.4 ms, p95 63.0. Per phase, mean ms: intents 1.4, fields 1.3, sensing 2.9,
decision 12.2, movement 6.7, interactions 9.3, physiology 5.3, colony 1.0, hash and other 0.3. A
`--cpu-prof` of the same run found no single hot spot in decision: `#move` 8 %, forager and nest steering
(`#forageDecide`, `#steerInNest`) 4-5 % each, the allocation census 5 %, the nurse target search is no
longer in the top 30. No safe optimisation was obvious, so none was made.


# ADR-008 change request (lane M1-D2, 2026-11-30)

For the architect. The rules, sources and arithmetic are in `docs/design/m1-colony-numbers.md`,
Revision 2026-11-30 (D2.1–D2.7). This section lists what ADR-008 has to say once they land, and the
text that is already stale. Nothing in `docs/adr/` was edited by this lane.

## New rules (addendum, after the developer lane lands them)

| ADR section | Change | Numbers file |
| --- | --- | --- |
| §a.2 activity class | Replace the class list with the load-mass rule. An ant that is not moving (stand states: nurse bout, FEED_AT_SOURCE, IDLE REST, trophallaxis cooldown) pays rest, whatever it holds. A moving ant pays `1 + (walk × (1 + 0.6 × 0.4 × fill + 1.0 × rLoad) − 1) × speed / speedUnits`, capped at `carryRatio` 5. Cost in Q8: `costQ12 = (restQ8 × factorQ8 × period) >> 4` | D2.1, D2.5 step 1 |
| §a.4 | Colony average 1.75 → 2.2 × rest = 62 µg; the reason (nurses work nonstop under brood compression) | D2.1 |
| §a.6 nurse row | A nurse takes up to `nursePortionsPerTripCount` (4) portions and tops up its crop at FETCH. It gives larval sugar only from a crop above 0.6 of capacity | D2.2 a, D2.3 |
| §c.3 laying | `eggsPerGameDay = target × satiety × brake`, where the brake is an EMA of `min(brakeP(hungry share; 0.3, 0.6, floor 0.25), brakeS(sugar store against 0.25 × target))`. One more ledger word in COLONY | D2.2 b |
| §c.5 | Famine trigger at a prey store under one portion (`cannibalismStartStoreUgPrey` 15). Triage: a larva stalled for 6 real days (3,314 ticks) is eaten, at most `cannibalPerEval` per colony per period, with 50 % of its protein recovered | D2.2 c |
| §e (nurse) | Random scan start over the 3 × 3 runs; nurse constants in tuning | D2.2 a |
| §k | Q2 ≤ 4.5; Q3 0.80–0.95 of the peak in t = 0–10; S2 = the share of foragers or surface ants among the first 2 % (of the workers at the cut) starvation deaths, ≥ 0.5 (S2 and Q3 pending the owner); B8 target value 1.87 (band unchanged) | D2.3 |

## Stale text to replace now (as built by M1-COLONY-FIX and the L. niger revision)

| Where | Now says | Replace with |
| --- | --- | --- |
| §a.1 table | crop cap 100 µg; reserve cap 10 µg | crop 150 µg; reserve 15 µg (`seifert2017` mass, N R7–R8) |
| §a.2 | rest 20 µg; `restQ8 = round(20 × 1000 × 256 / 7200) = 711` (2.78 ng per tick); 27.8 ng per visit | rest 28 µg; `restQ8 = 996` (3.89 ng per tick); 38.9 ng per visit |
| §a.2 | full crop lasts (100 + 10) / 20 = 5.5 game days; forager with an empty crop at ×3 lasts 0.17 game days | (150 + 15) / 28 = 5.9 game days; 15 / (28 × 3) = 0.18 game days |
| §a.2 activity class | "CARRY: `carriedType ≠ 0`, or moving with crop above offerAbove × cap" | the load-mass rule above (D2.1); until it lands the as-built rule is the old text, except that `moving` is `speed > 0` and task or idle state ≠ REST, not "moved this tick" |
| §a.3 | `realLoadUg` 100 µg for sugar and prey; ×120 = 12 mg per trip; one worker costs 76.7 µg of prey (1,000 × 28/365) | 150 µg each; ×120 = 18 mg; 118.1 µg (1,540 × 28/365). As built `loadMultiplier.sugarRatio` 2 and `preyRatio` 3 (game loads 300 and 450 µg; balance log first part) |
| §a.4 demand | sugar = workers × 35 + queen 130 + larvae × 27.8 µg; prey = larvae × 55.6 + eggs × 3.07 µg | sugar = workers × 49 (62 after D2) + 130 + larvae × 42.8; prey = larvae × 85.6 + eggs × 3.07 |
| §a.4 table (k = 1, 150 µg loads) | 10: 0.76 / 0.61 mg, 39 %; 100: 5.35 / 3.63 mg, 26 %; 1,000: 49.2 / 29.8 mg, 492 + 298 trips, 23 %; ×120: 4.1 + 2.5 trips | at 49 µg (N§5.3 revised): 10: 1.05 / 0.91 mg, 37 %; 100: 7.68 / 5.50 mg, 25 %; 1,000: 70.8 / 44.9 mg, 472 + 300 trips, 22 %; ×120: 3.9 + 2.5 trips. At 62 µg (D2): 10: 1.18 / 0.91 mg, 40 %; 100: 8.98 / 5.50 mg, 28 %; 1,000: 83.8 / 44.9 mg, 559 + 300 trips, 25 %. As built k (300 / 450 µg) at 62 µg, 1,000 workers: 279 + 100 trips, 108 foragers, 11 % |
| §a.4 after a sugar cut | drains at 35 µg per worker; store target 1 game day = 49 mg; crops 60 µg | drains at 49 µg (62 after D2); `storeBufferGameDays` 2 (addendum item 5); crops 60 % = 90 µg |
| §a.4 supply | 3 × 25 mg per game day, cap 50; prey 3 × 15 | R.3: 3 × 37.5, cap 75; prey 3 × 22.5, cap 45. As built ×2 sugar (75, cap 150); after D2 ×1.5 (56.25, cap 112.5) |
| §a.6 nurse row | portion 10 µg; "and top up its own crop" | 15 µg (N R13). The top-up was never built; D2 builds it |
| §c.2 table, queen `taskTarget` | "claiming nurse" | unused: no claim on the queen; any number of nurses feed her while her buffer is under half (`nurse.ts`, fix-pass step 1). A nurse's target search tries the queen before any larva |
| §c.3 protein | nurses feed her when `broodFed < 2 × proteinPerEgg × eggsPerWindow` | buffer cap = two satiety windows of laying at the target rate (`queenBufferCapNg`); hungry below half the cap and never during a famine |
| §c.4 | `proteinPerWorkerNg` = 76,700; larval sugar total 38.4 µg; eclosion lifespan jitter 0.2 | 118,137; 59.1 µg; `lifespanJitterFraction` 0.3 (lifespan 434 real days = 33.3 game days, `kramer2016`) |
| §d queen priority | "an eligible queen hungrier than the initiator beats the first worker found" | unchanged in trophallaxis; note that the nurse priority above is a separate, as-built rule |
| §e.2 / addendum item 2 | `forageShareFloorQ8` 153 | 89, plus the pool cap `forageShareCapQ8` 77 (0.30); the delivered-share cap of each nutrient (`forageTripCapQ8`); `forageEmptyQuitProb` 0.5; `forageSearchMaxS` 150 for living foragers |
| §m W2 | rest 20, colony average 35; 76.7 µg prey per worker | rest 28, average 49 (62 after D2); 118.1 µg |
| Addendum, trophallaxis item 5 | the living installer leaves `storeAccess` null | the store reach gate is on in living colonies (`storeReachCm` 12; queen exempt) |
| Addendum, queen and brood items 3 and 5 | `FAMINE_CLEAR_PORTIONS` 20 and `ORPHAN_AFTER_TICKS` 3,000 are code constants | tuning `famineClearPortionsCount` 20 and `orphanAfterSec` 300 |
| Outside ADR-008 | ADR-001 addendum point 3: 12 mg per trip at ×120; ADR-005 §5: 27.8 ng per visit | 18 mg; 38.9 ng |
