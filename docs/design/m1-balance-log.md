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


# Pass 3: D2 rules (lane M1-COLONY-FIX2, main at 0a0e6fe)

Implements `m1-colony-numbers.md` Revision 2026-11-30, D2.1-D2.7, in the order of D2.5. Each step
is its own commit with a failing-test commit before it. Measurements are
`fm colony m1-colony --seeds 6 --days 26|40 --jobs 6` (one wave, 6 seeds, seeds 1-6) on a host with
load average 25-45 (8 cores), so only sim numbers mean anything. Both goldens stayed at
`62dd5d6171510ed3` (trail-toy) and `5c5b41aa8cca2385` (war-duel) after every step: the living rules
live in `PhysiologySystem`, the nurse task, the brood/queen/colony systems and `loadSpecies`, which
toy and war scenarios never load.

## Steps and measurements

| Step | Change | Measured (6 seeds) |
| --- | --- | --- |
| 1 activity factor (D2.1) | `workerFactorQ8`: factor 1 when standing (IDLE REST, FEED_AT_SOURCE, nurse bout), else `1 + (walk x (1 + 0.6 x 0.4 x fill + 1.0 x rLoad) - 1) x speed / speedUnits`, ceiling 5; new data `activityFactor.internalLoadCostRatio` 0.6, `externalLoadCostRatio` 1, `castes.worker.cropFullLiquidMassFraction` 0.4, `colony.preyFreshPerDryRatio` 3.33; `avgMetabolismUgSugarPerRealDay` 49 to 62; `AVG_ACTIVITY_Q4` is `round(16 x avg / rest)` = 35 from tuning; Q8 constants 768 / 184 / 249 / 25 / 768 / 1280 as the recipe | 26 gd: workers 1,870-1,960 at gd 26 and no crash (before: crashes at 900-1,100 workers); B4 0.462, B5 0.156, B6 1.91, B7 0.24 / 0.63 / 0.14, B8 3.33 (all unchanged by this step, as expected: it only fixes the sugar burn). S3 (known risk): see the cut table below |
| 2 nurse drinks at FETCH (D2.3) | `crop += withdraw(sugar, cap - crop)` at the store; larval sugar only from the part of the crop above `nurseLarvaSugarAboveFillFraction` 0.6 | measured together with step 3 |
| 3 nurse throughput (D2.2 a) | `nurseSeekTimeoutS` 60, `nurseWaypointS` 10, `nurseFindPeriodTicks` 5, `nurseFeedRadiusContactCount` 2 now tuning; `nursePortionsPerTripCount` 4 (withdraw up to 4 portions, one portion per larva, the rest keeps SEEK); larva scan starts at `rand(seed, TASKS, tick, id, 21) % n` over the 3 x 3 runs and wraps once | 26 gd, steps 1-3: workers 2,630-2,750 at gd 26 (piles still x2), B1 8.1, B2 20.0, B3 3.6, B4 0.42 (now in band), B5 0.162, B6 1.88, B7 0.24 / 0.60 / 0.16, B8 3.33. The bloat did not go down: larvae are still 60 % of the brood, because nothing yet stops the laying |
| 4 laying brake (D2.2 b) | `ledger.brakeQ16` (one hashed word, with `triagePeriod`: 15 words per colony), EMA over the satiety window of `min(layBrakeQ16(hungry share), sugarBrakeQ16(store))`, updated at each window close in the colony phase; `eggsPerGameDay = target x satiety x brake` | see the finding below |
| 5 triage and famine (D2.2 c) | `brood.larvaTriageStallRealDays` 6 (3,314 ticks): in `#larva` a stalled larva whose `taskTimer` reaches it is eaten, at most `cannibalPerEvalCount` per colony per period, 50 % of its protein back to the store; `cannibalismStartStoreUgPrey` 0 to 15 | see the finding below |
| 6 sugar piles (D2.4) | x1.5 over R.3 (112.5 mg, renew 56.25 mg per gd) for `m1-colony` and the three cut scenarios | 40 gd with steps 1-7 and the nurse/brake data below: median B10 2,326 (over the band by 26) so x1.25 as the lane rule says (stock and cap 93.75 mg, renew 46.875 mg per gd); `m1-colony-lean` stays one third of the old values |
| 7 bands in `tools/colony.ts` | Q2 4.05 to 4.5, Q3 0.5-0.8 to 0.8-0.95, S2 = surface share of the first `ceil(0.02 x workersAtCut)` starvation deaths (`earlyStarvationSurfaceShare`, read at the first 100-tick sample that holds that many deaths); B8 target value 1.87 is documentation only (the band 1.2-2.2 is unchanged) | |

## Finding: with the recipe's numbers a young colony deadlocks (steps 4-5)

Steps 1-7 as written, 6 seeds, 40 gd: **214, 283, 118, 164, 191, 212 workers at gd 40**, B1 28.9
gd, B2 never. Diagnosis (one seed, daily census):

- A young colony has few hungry larvae (5-12). The nurse stimulus is `hungry / ((nurses + 1) x
  larvaePerNurse)` with `larvaePerNurseCount` 12, so 5-12 hungry larvae give a stimulus of at most
  0.4-1 x the median threshold and nobody becomes a nurse (nurses 0, idle 23-30, with 4 of 9 larvae
  hungry for days). Before D2 the bloat of hungry larvae hid this.
- The hungry share is then 0.6-0.8, the brake sits at its floor 0.25 (laying 5-9 eggs per game day
  against a target of 20-30) and triage eats 40 larvae by gd 8. The colony stops growing.

Data fixes (tuning, no code), measured on one seed to gd 17 (workers, brood : worker, hungry share):

| `larvaePerNurseCount` | brake h0 / h1 | workers at gd 17 | note |
| --- | --- | --- | --- |
| 12 | 0.3 / 0.6 | 34 at gd 10 | deadlock |
| 12 | 0.5 / 0.8 | 35 at gd 10 | still deadlocked: no nurses |
| 4 | 0.3 / 0.6 | 186 | brake 0.3-0.8, nurses swing 0 to 180 |
| 2 | 0.3 / 0.6 | about 500 | brake 0.3-0.5, growth slow |
| 3 | 0.5 / 0.8 | 656 | |
| 2 | 0.5 / 0.8 | 789 | brood 1.3 per worker |
| 2 | 0.45 / 0.75 | 836 | chosen; brood 1,037 : 836 workers, shares 0.35 / 0.41 / 0.25 |
| 2 | brake off, no triage | 76 at gd 7, larvae 92, hungry 65 | the old bloat |

Chosen: `larvaePerNurseCount` 12 to 2 (a nurse keeps about 2.7 larvae fed at the 4-portion throughput,
so 12 was never a capacity number), `layBrakeHungryShareStartFraction` 0.3 to 0.45,
`layBrakeHungryShareFullFraction` 0.6 to 0.75. The numbers file derived h0 and h1 from a feeding
delay of 53 s to 1,860 ticks, which assumes nurses are present; the measured hungry share of a
healthy colony is 0.3-0.45 (cohort feeding, nurse count swinging), so the band moved up by 0.15.

## Result: gate on `m1-colony` (20 seeds, 40 game days, `fm colony m1-colony --seeds 20 --days 40 --jobs 6 --gate`)

Final data: `larvaePerNurseCount` 2, laying brake 0.45 / 0.75 / floor 0.25, sugar piles x1.25 (stock and
cap 93.75 mg, renew 46.875 mg per gd), prey unchanged. Before is the "After" column of the M1-COLONY-FIX
result above (main at 0a0e6fe, same 20 seeds).

| Id | Band | Before (median) | After (median) | After, in wide band |
| --- | --- | --- | --- | --- |
| B1 100 workers (gd) | 6.5-10.5 | 8.8 | 7.07 | 20/20 pass |
| B2 1,000 workers (gd) | 17-25 | 21.0 | 17.72 | 20/20 pass |
| B3 doubling (gd) | 3.0-4.6 | 3.65 | 3.20 | 20/20 pass |
| B4 idle share | 0.30-0.45 | 0.43 | 0.414 | 19/20 pass |
| B5 forager share | 0.15-0.30 | 0.18 | 0.286 | 20/20 pass |
| B6 brood : worker | 1.0-1.6 | 1.94 | 1.286 | 20/20 pass |
| B7 egg / larva / pupa | 0.34 / 0.38 / 0.27 | 0.23 / 0.63 / 0.14 | 0.342 / 0.406 / 0.253 | 20/20 each, pass |
| B8 sugar : prey intake | 1.2-2.2 | 3.5 | 2.91 | 0/20 FAIL |
| B10 workers, last gd | 1,300-2,300 | 1,589 (5 of 20 crash) | 1,595 | 20/20 pass (workers 1,364-1,666, no crash) |

x1.5 piles gave a median B10 of 2,326 (6 seeds, 40 gd), over the band, so the lane rule took x1.25.
B9 is still not measured by `fm colony`.

## Result: cut scenarios (8 seeds, 32 game days, event at 1,000 workers)

| Id | Band | Before | After | |
| --- | --- | --- | --- | --- |
| S1 first starvation death | t 0.5-2.5 | 0.11 | 1.42 | pass 8/8 |
| S2 foragers or surface among the first 2 % of starvation deaths | >= 0.5 | 0.014 | 0.077 | FAIL 0/8 at this pass, see below; **now info-only** (owner decision 2026-11-30, Pass 5: S2 is report only) |
| S3 workers alive t = 5 / t = 9 | <= 0.5 / <= 0.1 | 0.009 / 0.004 | 0.02 / 0 | pass (the known risk did not materialise: with nurses drinking and the x1.25 store they last 1.4 gd to the first death, then fall fast) |
| S4 eclosions t = 0-2 | >= 0.7 | 1.18 | 1.55 | pass |
| P1 lay rate at t = 1 | <= 0.2 | 0.2015 | 0.563 | FAIL 0/8 |
| P2a / P2b eclosions | <= 0.1 / <= 0.02 | 0.018 / 0 | 0.287 / 0.09 | FAIL (1/8, 2/8) |
| P3 brood at t = 2 | <= 0.5 | 0.71 | 0.378 | pass 8/8 |
| P4a starvation deaths / workers t = 0-5 | < 0.01 | 0 | 0 | pass |
| Q1 eggs after the removal | 0 | 0 | 0 | pass |
| Q2 last eclosion | <= 4.5 | 10.5 | 3.79 | pass 8/8 |
| Q3 workers at t = 10 vs peak | 0.8-0.95 | 1.00 | 0.889 | pass 8/8 |
| Q4 orphan flag | <= 0.5 | 0.425 | 0.426 | pass |

(Status 2026-12-02: S2 is **info-only** since Pass 5 (below), so the FAIL in the S2 row is history, not a gate failure. The P1 and P2 FAILs of this table were closed by the famine triage of D3.2.)

(S2: the first run counted surface ants only, 0.0769; the re-run counts foragers by the task they had at
the previous sample, same value. B-rows of the cut runs are read at the event and are not the gate.)

## Bands not met, and why

1. **B8 (2.91 against 1.2-2.2).** Not a supply effect: prey patches x1.5 (6 seeds, 22 gd) left it at
   2.91. B8 is the cumulative sugar : prey intake by mass up to the 1,000-worker mark. The sugar store
   target is two game days of demand (`storeBufferGameDays` 2) and the store is built up while the
   colony grows (100-150 mg at gd 17-20), so intake runs ahead of the 1.87 that demand gives. A fix is
   a smaller store buffer or a B8 measured over a window with the store flat, not a data change.
2. **S2 (0.077).** The first 100 starvation deaths after the cut, by the task they had one sample
   earlier: 31 resting idle ants, 64 nurses, 5 foragers (first 400: 31 % idle, 49 % nurses, 16 %
   foragers in the nest or outside). The numbers file's derivation (foragers burn at 3.7 times rest and
   have no store) does not hold in the model: a forager has topped up its crop at the pile, while an
   idle ant drinks only below 0.2 fill and a nurse spends crop on larvae. Owner decision (D2.6 question
   1): accept "the first deaths are inside ants, nurses and idle" as the model's answer, or change
   `idleFeedBelowFillFraction` / the nurse keep-back so that outside ants starve first.
3. **P1, P2a, P2b (0.563, 0.287, 0.09).** One cause, seen in a one-seed census (every half game day
   after the cut): the cut empties the prey store, famine cannibalism and triage eat all 1,300 larvae
   in 0.5 gd and return 50 % of their protein (about 76 mg) to the store. With no larva left the brake
   term (larvae = 0) is 1, the famine flag clears at 20 portions, and nurses refill the queen from the
   recovered protein: her protein buffer goes from 254 ug to 950 ug in 0.4 gd and she lays at 0.94 of
   the old rate at t = 1.0. The new eggs hatch and are fed from the same store, so eclosions return at
   t = 2-3. Before D2 the same path existed but the stalled brood was eaten more slowly, which is why
   P1 was 0.2015. Candidate fixes (not built, each needs a gate re-run): hold the famine flag for
   `queenLayingSatietyWindow` after the last cannibalised item; or send the recovered protein to the
   larvae only, never to the queen; or count "no larvae" as a full brake when eggs exist.
4. **B4** has 1 of 20 seeds outside the wide band, still a pass; **B9** unmeasured.

## Other findings

- With `larvaePerNurseCount` 12 a colony with fewer than 6 hungry larvae never recruits a nurse
  (stimulus under the median threshold), so the laying brake and nurse recruitment deadlock in a young
  colony. The old value only worked because of the bloat. 2 is also about what a nurse can keep fed
  (2.7 larvae at 4 portions per trip).
- Nurse count still swings (0 to 400 of 1,500 within a game day): all nurses switch together when the
  stimulus crosses the median threshold, and the 4-portion trip empties a 5 mg prey store. It no longer
  hurts a band but a damping rule (rate-limited recruitment) would be better than data tuning.
- Triage and famine eat 30-60 larvae per game day at 400-1,000 workers (ledger `cannibalised`).


## Benchmark (`fm bench bench-20k-living --ants 20000 --ticks 200 --warmup 100`)

Load average 36-40 on 8 cores (the fix pass measured 16-18, tick mean 40.4 ms): tick mean 68.5 ms.
Per phase, mean ms: intents 2.5, fields 2.3, sensing 4.4, decision 20.6, movement 10.9,
interactions 16.2, physiology 9.6, colony 1.6, hash and other 0.3. Every phase is about 1.7 times
its value in the fix pass, which matches the 2.2 times higher load, so no phase got dearer in
proportion (physiology now evaluates the factor by mass: 5.3 to 9.6 ms, the same 1.8 times).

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

# Design decisions after Pass 3 (lane M1-D3, 2026-11-30)

Rules, arithmetic and the recipe are in `m1-colony-numbers.md`, Revision 2026-11-30 (b), D3.1–D3.8.
Nothing in `packages/` was changed. Summary for the next developer lane (Pass 4):

| Failing row (Pass 3) | Decision | Expected after D3 |
| --- | --- | --- |
| B8 2.91 | Measure **net intake over the 2 gd ending at 1,000 workers, counted at the piles** (minus growth of store, crops, reserves and loads in hand). Target re-derived from the pupation flow: 1.87 → 2.25, band 1.2–2.2 → 1.8–2.8, wide 1.0–2.8 → 1.5–3.3. No buffer change: the store is falling at the mark | 2.5–2.7 |
| P1 0.563, P2a 0.287, P2b 0.09 | **Famine triage**: the famine flag clears only on prey delivered from outside since it was set (ledger word `famineIncomeNg`, ≥ 20 portions = 300 µg); the two old clear branches go. During a famine nurses feed only larvae at progress ≥ `famineFeedMinLarvaProgressFraction` 0.7 | P1 0.05–0.12, P2a 0.02–0.08, P2b 0–0.01, P3 0.1–0.3 |
| S2 0.077 | Default (owner to confirm): **forager fuel rule**, a forager drinks only to `forageFuelFillFraction` 0.3 of its crop at LEAVE and at the entrance; the pile drink stays full. Fallback if rejected: S2 info-only | S2 ≥ 0.5, S1 0.9–1.6 |

Probe for B8 (throwaway script, seeds 1–3 of `m1-colony`, main at aa95a96, read at the 1,000-worker
sample): cumulative 2.87 / 2.89 / 2.94; deliveries over the last 2 gd 2.19 / 2.24 / 2.24; net intake
2.60 / 2.52 / 2.62. Sugar in 80 mg per gd, prey in 36 mg per gd; the sugar store fell 47–56 mg and the
crops rose 40–45 mg over those 2 gd. The sugar intake means about 80 µg per worker against the 62 µg
budget: Pass 4 should report the mean activity factor at 700–1,000 workers.

FIX2 data deviations: `larvaePerNurseCount` 2, laying brake 0.45 / 0.75, sugar piles ×1.25 are all
**accepted** (D3.4). Nurse-swing damping is **deferred** to M1 polish; the rule (nurse stimulus capped by
the trips the prey store can fill) is recorded in D3.4.

ADR-008 items for the architect once Pass 4 lands: §c.5 famine clear rule and the feeding clause; one more
COLONY ledger word (16 per colony); §a.5 forager refills to the fuel level; §k B8 definition and band.

# Pass 4 (lane M1-COLONY-FIX3, 2026-11-30)

Recipe: `m1-colony-numbers.md`, Revision 2026-11-30 (b), D3.6. Built in recipe order, one failing-test
commit before each step: D3.1 B8 by net intake at the piles (tools), D3.2 famine income clause
(sim, ledger word `famineIncomeNg`, COLONY section 15 to 16 words per colony, both old clear branches
deleted), D3.3 famine feeding clause (`colony.famineFeedMinLarvaProgressFraction`), D3.4 forager fuel
rule (`colony.forageFuelFillFraction` 0.3, own commits, owner has not confirmed it). Goldens unchanged
(trail-toy `62dd5d6171510ed3`, war-duel `5c5b41aa8cca2385`; `pnpm check` runs both), `pnpm check` passes,
`pnpm test:emergence` PASS, `fm budget` OK on all five scenarios. Load average during the runs below
was 20-39 on 8 cores, so the runs took 1-2 hours each; a number never depends on the load.

## Data and rule changes

| What | Value |
| --- | --- |
| `colony.famineFeedMinLarvaProgressFraction` (new) | **0.8** (Q16 52,429). The recipe's 0.7 left P2a at 0.2007 (8 seeds), so the recipe's data-only fallback to 0.8 was taken; both are reported below |
| `colony.forageFuelFillFraction` (new) | 0.3 (Q8 77). 1.0 switches it off |
| `colony.famineClearPortionsCount` | 20, now counts portions delivered from outside since the famine began (schema description changed) |
| Ledger | `famineIncomeNg` (hashed, after `famine`); reset on the 0 to 1 transition; added to at a forager UNLOAD of a prey load while the flag is set; the flag clears at 300 ug (15 ug x 20) |
| Nurse | in a famine only larvae with `broodProgress` at or above the fraction are accepted as targets; the census (hungry share) still counts them |
| Forager | at LEAVE and at the entrance on return drinks only to `(cropCap x 77) >> 8` (45,117 ng); a sugar pile still fills the crop |
| Tools | B8 = net intake at the piles over the 2 gd ending at the 1,000-worker sample (`netIntakeRatio`, `PileTakeCounter`), band 1.8-2.8, wide 1.5-3.3; info rows `B8cum` (old rule) and `Wburn` (implied sugar burn per worker per gd) |

## Result: `fm colony m1-colony --seeds 20 --days 40 --jobs 4` (final data, main at the lane head)

| Id | Band | Pass 3 (median) | Pass 4 (median) | Pass 4, in wide band |
| --- | --- | --- | --- | --- |
| B1 100 workers (gd) | 6.5-10.5 | 7.07 | 7.08 | 20/20 pass |
| B2 1,000 workers (gd) | 17-25 | 17.72 | 18.15 | 20/20 pass |
| B3 doubling (gd) | 3.0-4.6 | 3.20 | 3.34 | 20/20 pass |
| B4 idle share | 0.30-0.45 | 0.414 | 0.401 | 19/20 pass |
| B5 forager share | 0.15-0.30 | 0.286 | 0.285 | 20/20 pass |
| B6 brood : worker | 1.0-1.6 | 1.286 | 1.242 | 20/20 pass |
| B7 egg / larva / pupa | 0.34 / 0.38 / 0.27 | 0.342 / 0.406 / 0.253 | 0.341 / 0.407 / 0.253 | 20/20 each, pass |
| **B8 sugar : prey** | **1.8-2.8 (was 1.2-2.2)** | **2.91 (cumulative), FAIL 0/20** | **2.292 (net at the piles)** | **20/20 pass** |
| B8cum (info, old rule) | - | 2.91 | 2.913 | - |
| B10 workers, last gd | 1,300-2,300 | 1,595 | 1,714 | 20/20 pass (workers 1,513-1,882) |
| Wburn (info) | - | - | 76.6 ug per worker per gd | - |

B6 and B7 moved by under 0.05 (the "stop and report" level of D3.2), B8cum is unchanged within 0.01, so the famine
and fuel rules do not touch a fed colony. B8 came out at 2.29, under the 2.5-2.7 the recipe expected (the
probe's net value 2.52-2.62 was at main aa95a96, 3 seeds, before the pile drink was counted, which should have
added about 0.1); it is 0.5 above the lower edge of the band. The 8-seed runs of the cut scenarios give 2.29-2.37 for the same number, so it is not seed luck.

**Activity factor (D3.1 finding).** The sugar the colony takes from the piles, minus its growth in holdings,
the larval share (59.1 ug per eclosion) and the queen (130 ug per gd), divided by the mean workers of the
last 2 gd before the 1,000 mark, is **76.6 ug per worker per gd** (20 seeds; 76.3-77.7 in the 8-seed runs). The
budget was 62 ug; the rest burn is 28 ug, so the mean factor is **about 2.7** (budget 2.2). It is an implied
value (the queen figure is the numbers-file one), not a per-ant reading. The cause is not found; candidates are the nurses at 2.7 x rest
working non-stop and foragers at 3.5 x rest being 28 % of the workers (B5 0.285).

## Result: cut scenarios (8 seeds, 32 game days, event at 1,000 workers; final data unless noted)

| Id | Band | Pass 3 | Pass 4 | |
| --- | --- | --- | --- | --- |
| S1 first starvation death (t) | 0.5-2.5 | 1.42 | 1.486 | pass 8/8 |
| S2 foragers or surface among the first 2 % | >= 0.5 | 0.077 | **0.0476** | **FAIL 0/8** |
| S3 workers alive t = 5 / t = 9 | <= 0.5 / <= 0.1 | 0.02 / 0 | 0.038 / 0 | pass |
| S4 eclosions t = 0-2 | >= 0.7 | 1.55 | 1.579 | pass |
| P1 lay rate at t = 1 | <= 0.2 | 0.563 | **0.119** | pass 8/8 |
| P2a eclosions t = 2-3 | <= 0.1 | 0.287 | **0.035** (0.7: 0.2007 FAIL) | pass (median; 6/8 seeds under 0.1) |
| P2b eclosions t = 4.5-5.5 | <= 0.02 | 0.09 | **0** | pass 8/8 |
| P3 brood at t = 2 | <= 0.5 | 0.378 | **0.037** (0.7: 0.0495) | pass 8/8 |
| P4a starvation deaths / workers t = 0-5 | < 0.01 | 0 | 0 | pass |
| P4b workers t = 5 vs the cut (info) | - | - | 1.359 | info |
| Q1 / Q2 / Q3 / Q4 | 0 / <= 4.5 / 0.8-0.95 / <= 0.5 | 0 / 3.79 / 0.889 / 0.426 | 0 / 3.514 / 0.945 / 0.431 | pass 8/8 (Q3 inside the band, 0.005 under its top) |

Protein cut at the fraction 0.7 (8 seeds; code D3.1-D3.3, started before the fuel commit, so most likely without
the fuel rule): P1 0.1043, P2a **0.2007 (FAIL, 1/8 seeds)**, P2b 0, P3 0.0495, P4a 0. At 0.8 with the fuel rule:
P1 0.1191, P2a 0.0352, P2b 0, P3 0.0368, P4a 0. The famine clause works as designed for P1, P2b and P3; P2a needs
the last fifth of the larval stage, not the last third (the recipe's `s` of 1.2-1.6 is a little higher in the model,
and the larvae the clause admits finish later than the nominal t = 1.8-1.9).

### S2 with and without the fuel rule (m1-sugar-cut, 8 seeds, same seeds)

| Variant | S1 | S2 | S3a | B4 |
| --- | --- | --- | --- | --- |
| fuel 1.0 (off), famine fraction 0.7 | 1.432 | 0.05 | 0.032 | 0.426 |
| fuel 0.3, famine fraction 0.7 | 1.468 | 0.05 | 0.035 | 0.469 (FAIL, median over the 0.45 band; seed noise, see below) |
| fuel 0.3, famine fraction 0.8 (final) | 1.486 | 0.0476 | 0.038 | 0.392 |

**The fuel rule does not fix S2.** One-seed census of the first 40 starvation deaths after the cut (a throwaway script,
task one sample earlier): without the rule 22 nurses, 16 idle, 1 forager, 1 undertaker; with it 22 nurses, 15 idle,
3 foragers. The first death moves from t = 1.47 to 1.56. Every one of them had an **empty crop** at the previous sample:
the whole colony runs its crop to zero within a tenth of a game day once the store is empty, and the order of death among
the empty ones is by reserve burn, and the foragers still hold 45 ug of fuel from their last drink at the entrance while
the inside ants (nurses that spent their crop on larvae, idle ants that drink only under 0.2) were already empty. A forager
leaving on 0.3 of a crop does not change who holds the last sugar, because every forager drinks at the entrance on return
as long as the store has any. Over the first 4 gd after the cut (about 2,100 deaths) the dead were: nurses 490, idle 367, foragers 544 + 14,
undertakers 661 (no-fuel run, 1 seed; the fuel run is within 10 % of it).

Recommendation (the owner's call, D3.7 Q1): take the D3.3 fallback, **S2 becomes info-only**, and revert the fuel
rule (commit "feat(sim): forager fuel rule ...", plus its test commit) because it costs a rule and a tunable and moves
nothing the gate measures: B4, B5, B8, B10 and S1 are the same with it and without it within seed noise. If the owner
wants forager deaths first, the lever is who holds the last sugar, not the size of the foragers' crop (for example
foragers do not drink at the entrance when the store is under one game day of demand, so they leave with what they had).

B4 in the 8-seed runs moves between 0.39 and 0.47 with the data and the seeds (the median band is 0.30-0.45), and
is 0.401 over 20 seeds; the 8-seed cut scenarios do not judge it.

## ADR-008 section k exit gate

Every judged row passes on all four scenarios **except S2** (0.0476, 0/8; info-only if the owner accepts the D3.3 fallback).
B9 (trophallaxis spread) is still not measured by `fm colony`. So the gate does **not** pass in full: it passes with
S2 info-only and B9 still open. `LIVING_SCENARIOS_ENABLED` was not touched.

## Benchmark (`fm bench bench-20k-living --ants 20000 --ticks 200 --warmup 100`)

Load average 16-18 on 8 cores: tick mean **44.2 ms** (p95 63.5, max 110.5). Per phase, mean ms: intents 1.4, fields 1.4,
sensing 3.2, decision 13.6, movement 7.3, interactions 10.1, physiology 5.8, colony 1.1, hash and other 0.3. The fix pass
measured 40.4 ms at load 16-18, so the extra ledger word, the nurse comparison and the fuel level cost under 10 %,
within the run to run spread on this host.

## Open points for the next pass

1. S2: owner answer to D3.7 Q1 (this pass recommends info-only, and reverting the fuel rule).
2. Mean activity factor 2.7 against the 2.2 budget: not explained. A per-ant reading (mean factor by task, from the
   physiology system) would show whether it is the nurses, the foragers or the idle ants.
3. B8 is 2.29 against an expected 2.5-2.7: the band holds, but the prey side of the model takes a larger share than the
   D3.1 probe suggested. Not investigated.
4. Nurse swing and B9 are still out of scope.

# Pass 5 (M1-GATE-CLOSE, 2026-11-30): fuel rule removed, S2 report-only

Owner decisions of 2026-11-30: S2 (starvation order after a sugar cut) is report only, and the forager fuel
rule (D3.4) is removed because it changed nothing measured.

Changes: `git revert` of `756546c` and `bc9d5c8` (the tuning key `colony.forageFuelFillFraction`, its schema entry,
the generated type, the scenario/colony-tuning wiring and the rule are gone; `famineFeedMinLarvaProgressFraction`
stays at 0.8). `fm colony`: S2 and B9 are info rows (B9 is proved by the sim test, see below). The goldens did not
move: trail-toy `62dd5d6171510ed3`, war-duel `5c5b41aa8cca2385`.

## Result: `fm colony m1-colony --seeds 20 --days 40 --jobs 6 --gate` (host load 20-29)

| Band | Band (median) | Median | In wide band | Result |
| --- | --- | --- | --- | --- |
| B1 | 6.5-10.5 | 7.07 | 20/20 | pass |
| B2 | 17-25 | 18.26 | 20/20 | pass |
| B3 | 3.0-4.6 | 3.39 | 20/20 | pass |
| B4 idle share | 0.30-0.45 | 0.4412 | **17/20** | **FAIL (needs 18/20)** |
| B5 | 0.15-0.30 | 0.286 | 20/20 | pass |
| B6 | 1.0-1.6 | 1.24 | 20/20 | pass |
| B7e / B7l / B7p | see ADR | 0.348 / 0.404 / 0.256 | 20/20 each | pass |
| B8 net intake | 1.8-2.8 | 2.36 | 20/20 | pass |
| B10 | 1,300-2,300 | 1,659 | 20/20 | pass |
| Wburn, B8cum | info | 76.3 ug/gd, 3.02 | | info |
| S2 | info | 0.08 (sugar cut, 8 seeds) | | info |

B4 was 0.43 and 18/20 in Pass 4 with the fuel rule. Without it the median is still inside the median band (0.4412 <
0.45) but one more seed leaves the wide band (0.25-0.50). So the fuel rule did move the idle share of a fed colony
(it was "measured to change nothing" only for S2 and the cut scenarios). Not tuned in this lane: it is the owner's call
(accept 17/20, widen the wide band, or retune), see the open points.

Cut scenarios (8 seeds, 32 gd, `--jobs 4`):

| Scenario | Rows | Result |
| --- | --- | --- |
| m1-sugar-cut | S1 1.4 (0.5-2.5), S3a 0.031, S3b 0, S4 1.60, S2 0.08 (info) | all pass |
| m1-protein-cut | P1 0.117, P2a 0.032 (7/8), P2b 0, P3 0.036, P4a 0, P4b 1.36 (info) | all pass |
| m1-queen-removed | Q1 0, Q2 3.54, Q3 0.886, Q4 0.425 | all pass |
| m1-colony-lean | plateau check: 327-428 workers at gd 32 (one third of the supply); the m1-colony bands B2-B8 do not apply (0/8 reach 1,000 by design) | reported |

B9 (trophallaxis spread): not measured by `fm colony` (it needs a scratch counter that the sim does not keep). It is
covered by the sim test `trophallaxis.test.ts` "spread from returning foragers (B9 mechanism)": foragers landing at one
edge of a 14 x 11 cm chamber with 154 re-placed workers reach 0.932 of the workers at 0.25 gd and 1.0 at 1 gd (band
>= 0.5 / >= 0.8, wide >= 0.4 / >= 0.7). The test asserts only the wide band. It uses the existing `onExchange`
test hook, so the hash is not affected. The B9 row in `fm colony` is an info row that points there.

Other gates: goldens unchanged; `pnpm test:emergence` PASS (two-sources layouts; the equal layout is the reported
control); `fm budget` OK for every scenario; `fm bench bench-20k-living --ants 20000 --ticks 200 --warmup 100`:
26.55 ms mean at load 17 (the 10 ms WASM decision threshold is still OVER, as in Pass 4).

## ADR-008 section k exit gate

Not passed in full: B4 is 17/20 in the wide band (needs 18/20). Every other judged band passes, S2 and B9 are info
or covered. `LIVING_SCENARIOS_ENABLED` stays false.

# Pass 6 (M1-B4, 2026-12-02): idle-share nudge, gate closed

Owner decision of 2026-12-02: nudge the rules a little (no band change, no 18/20 change, no fuel rule) to bring B4 back
to 18/20. One data-only change, one candidate value, first try.

Change: `colony.taskQuitPerEvaluationProb` 0.008 -> 0.007 (range 0.004-0.02, `packages/data/src/tuning.json`).

Why this tunable: idle share is the balance between the rate at which an ant leaves a task (this probability, per
evaluation every 10 ticks; mean in-nest bout 125 s at 0.008, 143 s at 0.007) and the rate at which an idle ant takes one
(the threshold response, `thresholdBaseQ8`, spread and age bias). Lowering the quit probability by 12.5 % lengthens task
bouts and so moves a share of the workers from idle to busy, without touching anything that shapes the stimuli or the
thresholds, which the B5-B8 rows depend on (forager share, two-nutrient balance, brood ratios). It is a design estimate
with no measured value behind it (m1-colony-numbers section 8), so a 12.5 % step inside its range has no source to
contradict. Forager quits (`forageQuitPerTripProb`, `forageEmptyQuitProb`) are separate keys and were not touched.

## Result: `fm colony m1-colony --seeds 20 --days 40 --jobs 6 --gate` (host load 12-26)

| Band | Band (median) | Pass 5 | Pass 6 median | In wide band | Result |
| --- | --- | --- | --- | --- | --- |
| B1 | 6.5-10.5 | 7.07 | 7.10 | 20/20 | pass |
| B2 | 17-25 | 18.26 | 18.29 | 20/20 | pass |
| B3 | 3.0-4.6 | 3.39 | 3.33 | 20/20 | pass |
| B4 idle share | 0.30-0.45 | 0.4412 (17/20) | **0.3987** | **19/20** | **pass** |
| B5 | 0.15-0.30 | 0.286 | 0.285 | 20/20 | pass |
| B6 | 1.0-1.6 | 1.24 | 1.25 | 20/20 | pass |
| B7e / B7l / B7p | see ADR | 0.348 / 0.404 / 0.256 | 0.349 / 0.401 / 0.251 | 20/20 each | pass |
| B8 net intake | 1.8-2.8 | 2.36 | 2.30 | 20/20 | pass |
| B10 | 1,300-2,300 | 1,659 | 1,675 | 20/20 | pass |
| Wburn, B8cum | info | 76.3, 3.02 | 76.5, 3.00 | | info |

The median moved by 0.043, more than the 0.01-0.02 aimed at (the response is steeper than assumed), and it landed
mid-band instead of near the 0.45 edge. Nothing else moved beyond seed noise. The workers at 40 gd are 1,435-1,745.

Cut scenarios (8 seeds, 32 gd, `--jobs 4`): m1-sugar-cut S1 1.49, S3a 0.035, S3b 0, S4 1.54, S2 0.0476 (info);
m1-protein-cut P1 0.116, P2a 0.032 (7/8), P2b 0, P3 0.032, P4a 0, P4b 1.36 (info); m1-queen-removed Q1 0, Q2 3.61,
Q3 0.891, Q4 0.425. All judged rows pass. B4 on 8 seeds reads 7/8 in the wide band (median 0.4196): the 8-seed runs do not
judge B4 (needs 18/20); it is the same seed outside the band as in the 20-seed run.

Other gates: goldens unchanged (trail-toy `62dd5d6171510ed3`, war-duel `5c5b41aa8cca2385`; the data key is read only by
the living sim); `fm budget` OK for every scenario; `pnpm test:emergence` PASS (the equal layout stays the reported control).

## ADR-008 section k exit gate

Passes: every judged row on the 20-seed m1-colony run and on the three cut scenarios; S2 is report-only (owner,
2026-11-30) and B9 is proved by `trophallaxis.test.ts`.
