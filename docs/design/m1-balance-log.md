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
