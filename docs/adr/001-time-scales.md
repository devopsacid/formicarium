# ADR-001: Time scales

- Status: Accepted (working decision, owner may revise)
- Date: 2026-11-28
- Governs: M0.3 kernel, M0.5 fields, M0.6 agent; later ADR-005 (data units)
- Sources: `docs/spec.md` §3 "Time", §4, §5 "Pheromone system", §12 "Loop", §13; `docs/implementation-plan.md` §2 D1, §3 item 7

## Context

Spec §3 says one game day is 12 real minutes (120:1) and that "movement, foraging trips and
pheromone decay run on this clock". Read literally, an ant at `speedCmS: 3.0` (spec §13 species
JSON) would cover 36 cm per 100 ms tick, which rules out trail following on a 2 cm field grid
(plan D1). The spec also scales life history by 28/365 (§3) and gives pheromone half-lives in
minutes of game time that equal the real-time reading (§5 food trail 4 min = `trailHalfLifeS: 240`).

## Options

1. One 120:1 clock for everything (spec §3 literally). Rejected: movement breaks (above).
2. **Three duration classes on one sim clock (plan D1).** 1 sim s = 1 real s at 1×; behaviour
   uses real seconds, the diel cycle is 720 sim s, life history is scaled by 28/365 in days.
3. Variable tick length per system. Rejected: breaks the single deterministic tick order (§13).

## Decision

Option 2. There is exactly one clock, the **tick** counter (uint32). Every duration and rate in
the sim is converted to ticks or per-tick values once, when data is loaded.

### Canonical constants (`packages/sim/src/time.ts`, re-exported by `packages/protocol`)

```ts
export const TICKS_PER_SIM_SECOND = 10;          // tick = 100 ms of sim time
export const SIM_MS_PER_TICK = 100;
export const SIM_SECONDS_PER_DAY = 720;          // 12 min at 1x
export const TICKS_PER_DAY = 7_200;
export const SEASONS_PER_YEAR = 4;
export const DEFAULT_DAYS_PER_SEASON = 7;        // tuning value (spec §3); loaded from data
export const REAL_DAYS_PER_REAL_YEAR = 365;
export const REAL_SECONDS_PER_REAL_DAY = 86_400;
export const DIEL_COMPRESSION = 120;             // 86_400 / 720
export const SPEED_LEVELS = [1, 3, 10] as const; // ticks per wall second = 10 * level; pause = no ticks
export type SpeedLevel = (typeof SPEED_LEVELS)[number];

// Derived at init from tuning (integers only):
// daysPerYear = SEASONS_PER_YEAR * daysPerSeason          (default 28)
// ticksPerYear = daysPerYear * TICKS_PER_DAY              (default 201_600)
// life-history factor = daysPerYear / 365 as the rational (daysPerYear, 365), never a float
```

A tick count is a JS number holding a uint32. Never apply `| 0` to it (it goes negative after
2^31). At 1× a uint32 tick overflows after 13.6 real years of play; no wrap handling is needed.

### Duration classes

| Class | Real-world input | Conversion to sim | Examples |
| --- | --- | --- | --- |
| Behaviour | real seconds (`…S`, `…CmS`) | ×1: `ticks = round(s * 10)` | speeds, pheromone half-lives, trip times, contact and fight durations, alarm response |
| Diel | fraction of a day | `ticks = round(f * 7200)` | light, daily temperature curve, foraging window, human meals, fog fade (§9) |
| Life history | real days (`…Days`) | `ticks = round(d * daysPerYear * 7200 / 365)` | egg, larva, pupa, lifespans, generation times, flowering season, seed fall |
| Calendar | game days / seasons | `ticks = days * 7200` | season length, winter, nuptial flight day, territory fade |
| Daily rate | amount per real day (`…PerDay`) | per game day = per real day; `perTick = perDay / 7200` | metabolism, plant energy fixation, honeydew production |

Rules:

- Conversions happen once in a data loader with exact integer or correctly rounded double
  arithmetic (`Math.round` of a product of two data numbers) and are stored as integers or
  `Math.fround` values. No conversion runs inside a tick.
- Life-history conversion multiplies before dividing: `Math.round((d * daysPerYear * 7200) / 365)`.
- Code unit suffixes: `Ticks`, `Sec` (sim seconds), `GameDays`, `RealDays` (data only), `Pu`
  (position unit, 1/256 cm, ADR-002), `Cm`, `PerTick`, `PerGameDay`. A variable without a unit
  suffix that holds a quantity fails review.
- Rate ×120: a rate given per real day applies per game day, i.e. ×120 per sim second relative
  to the real per-second rate. **This applies to every energy flow, including the energy value
  of a carried load and of a trophallaxis transfer** (see Consequences, point 1).
- Speed levels change only how many ticks run per wall-clock second. 1× and 3× give
  bit-identical states; 10× switches on the reduced-detail path (ADR-003), so speed is logged
  as an intent (ADR-004).

### Worked values (default 28-day year)

| Quantity | Spec value | Sim value |
| --- | --- | --- |
| Worker speed | `speedCmS: 3.0` | 0.3 cm/tick; 1229 speed units (ADR-002, 1/4096 cm/tick) |
| Food trail half-life | 4 min, `trailHalfLifeS: 240` | 2,400 ticks |
| Home marker / alarm / dig / no-entry | 20 min / 20 s / 2 min / 3 min | 12,000 / 200 / 1,200 / 1,800 ticks |
| Brood hunger / queen signal | 1 min / 5 min | 600 / 3,000 ticks |
| Egg (`eggDays: 12`) | table: 10 min | 6,628 ticks = 11.05 min |
| Larva, pupa (`larvaDays`, `pupaDays`: 18) | table: 16 min | 9,942 ticks = 16.6 min |
| Worker (`lifespanDays: 500`) | table: 28–56 game days | 276,164 ticks = 38.4 game days |
| Day / season / year | 12 min / 7 days / 28 days | 7,200 / 50,400 / 201,600 ticks |
| 10× | — | 100 ticks/s; day = 72 s; year = 33.6 min |
| Tick cadences (§13 tick order) | env 50, diffusion 5, task 10, population 100 ticks | 5 s, 0.5 s, 1 s, 10 s of sim time; all fit |

## Spec numbers checked against this reading

Fit: tick 100 ms and 10 Hz (§12); day 12 min, year 28 days = 5.6 h (§3); all §5 half-lives
except the two below; worker 1–2 years → 28–56 game days; queen 15–25 years → 15–25 game years
(≥ the 5–15-year colony-life mode, §10, so "whole game" holds); male "weeks" → 2–3 game days
= 26–39 real days; species JSON speed and brood days; all §13 cadences; 3× within the 25 ms
budget (§13).

Do not fit, with the resolution adopted here:

1. **§3 "movement, foraging trips and pheromone decay run on this clock".** Superseded by this
   ADR: they run on the behaviour class. The owner should reword §3.
2. **Egg 10 min (§4 table) vs `eggDays: 12` (§13).** 12 days → 11.05 min; the 10–14 day range
   → 9.2–12.9 min. The data file is the source of truth; the spec table is illustrative.
3. **Territory mark half-life "1 game day" (§5).** It is the only calendar-class half-life
   (7,200 ticks), and it is shorter than the home marker's 20 min = 12,000 ticks, although both
   "mark territory". §8 also says marks "fade over a game day" (fade time, not half-life).
   Resolution: half-life = 7,200 ticks as the table says; game-designer to confirm the ordering
   versus the home marker in M4. Not M0-relevant.
4. **Death cue "until removed" (§5).** Not a half-life. Fields get a `decays: false` flag
   (k = 1); the cue is removed with the corpse. The delay before the cue appears is behaviour
   class (real seconds) unless ADR-005 says otherwise.
5. **Metabolism "units per tick" (§4).** Valid only while the tick is 100 ms, and wrong for
   agents stepping 5 ticks at once at 10×. Resolution: data gives rates per game day; the loader
   converts to per tick; systems multiply by the step length `dt` (ADR-003).
6. **Aphid herd "grows 10–20 % per day" (§6).** Population growth is the inverse of a
   generation time, so it is life history: per game day it becomes `(1+r)^(365/28) − 1`
   (×3.5 to ×10.8 per game day), which keeps real growth per season. Read as per game day, aphid
   generations would be 13× slower than ant brood. Resolution: life-history class, capped by
   carrying capacity; game-designer confirms in ADR-005 / M3.6.
7. **Session length (§1 "a full colony life is 8–15 hours") vs colony life of 5–15 game years
   (§10).** At 1× a year is 5.6 h (about 4.2 h with winter fast-forwarded), so 5–15 years is
   21–84 h at 1× and 2.1–8.4 h at 10×. The two fit only if most play runs at 3× to 10×.
   Owner decision; does not block M0.
8. **Human weekly routine (§9: mowing on Saturday, holiday week) vs a 7-day season.** A
   7-game-day week equals a season (4 mowings a year). Owner or game-designer to choose for M5:
   weekly events by real frequency scaled as life history (mowing every 0.54 game days) or a
   calendar week of 7 game days.

## Consequences / open points

1. **Energy balance (gap in plan D1).** Foraging is behaviour class: a forager makes the same
   trips per sim second as a real ant, so a 720 s game day holds 1/120 of a real day's trips.
   If only metabolism were ×120, colonies would be 120× short of food. Decided: the ×120 applies
   to all energy flows (metabolism, intake per load, transfers). Equivalent statement for
   balancing: per-second energetics keep real ratios, and life-history energy totals (brood
   cost, winter fat, plant seasonal biomass) are 28/365 of their real-day totals, because they
   accrue over life-history durations at daily rates. ADR-005 fixes the energy unit; M1.9
   calibrates. Stocks that set starvation time (crop, reserve) are a balance target, not derived.
2. Season length is tuning data; changing it changes every life-history tick count. Saves and
   input logs record the data hash (ADR-004), so a replay never runs with different tuning.
3. Real-world values in §5 are taken as given; checking them against literature is the M1.1 and
   M5.14 data pass, not this ADR.
4. Temperature-dependent development (§4, Q10 ≈ 2) scales life-history progress per tick by a
   table factor (ADR-002 rules); M3.1.

## Addendum 2026-11-28: as built, and M1 amendments

Checked against main `5436f27`. The original text above is not changed; where the two disagree,
this addendum wins.

1. **Where the constants live.** The canonical time constants are in
   `packages/protocol/src/time.ts`. `packages/sim/src/time.ts` re-exports them and adds the
   load-time helpers `behaviourTicks`, `dielTicks`, `lifeHistoryTicks`, `daysPerYear`,
   `ticksPerYear` and `dayClock`. This reverses the ownership the Decision section gave ("sim,
   re-exported by protocol"). The reason: `render`, `ui` and the worker need the constants
   without importing `sim`, and the main thread must never import `sim` (CLAUDE.md, lint rule).
2. **Clock face.** One game day (7,200 ticks) is shown as 24 clock hours by `dayClock` (sim) and
   `worldClock` (`packages/ui/src/clock.ts`). At 1× the clock therefore runs 120 times faster
   than real time: one real minute is 600 ticks, which is two clock hours. This is by design
   (diel class), not a bug.
   - The HUD reads "Day N, hh:mm, season" (`packages/ui/src/i18n/en.ts`, key `clock.label`).
   - The season comes from `DEFAULT_DAYS_PER_SEASON`, not from tuning. It must read the loaded
     season length once tuning carries one (M3.1).
3. **Consequence 1 amended (energy).** These are working decisions of 2026-11-28, made by the
   coordinator for the owner. The details are in ADR-008 §a and ADR-005 §5.
   - **Metabolism** stays a daily rate, as written: per real day = per game day, so ×120 against
     per-second rates.
   - **Load value.** The value of a carried load is **not** ×120. A load is the real load × a
     tuning multiplier k ∈ [1, 120], default 1.
     - Read literally, ×120 means 12 mg of sugar per trip, about 12 × the ant's body mass.
     - A 1,000-worker colony would then need about 4 trips per game day, and no trail could form
       (`docs/design/m1-colony-numbers.md` §5.2).
     - The compression shows instead as foragers working continuously at real speed (duty
       cycle), and in protein: one prey item raises about one worker.
   - **Trophallaxis transfers** are movements between stocks (a fraction of the crop-fill gap per
     contact). They are not per-second flows ×120.
   - **Stocks** (crop and reserve capacities) are game-unit balance targets and are not
     time-scaled. A colony therefore starves over 2–8 game days, not the strict life-history
     0.54 game days. This makes concrete the sentence "stocks … are a balance target, not
     derived".
   - **Life-history totals** (protein per worker raised, protein per egg, larval sugar) are
     × Y/365, as written.
   - **Life-history rates.** A new class. Counts and hazards given per real day (egg laying,
     outside mortality) are × 365/Y per game day; read as daily rates they would make colonies
     13× too small. ADR-005 §5 adds this class, and the `stock` and `design` classes, to the
     table in this ADR.
4. **Point 4 superseded (death cue).** The death-cue delay is a design value of 60 sim seconds,
   not converted (ADR-008 §f.3; numbers file C5). The real delay, one hour to two days, would in
   the behaviour class be up to 5 game days or more. The cue is a property of the corpse, not a
   field; `PheromoneType.DeathCue` stays reserved.
5. **Data suffixes.** Data files use `RealDays`, `RealYears` and `PerRealDay` for real-world
   inputs, as in the numbers file. The spec's `eggDays` and `lifespanDays` are renamed
   accordingly (ADR-005 §3).
6. **Age bands.** The spec §4 bands (first 20 % and last 40 % of lifespan) are replaced by
   absolute ages in the life-history class: callow to 5, nurse bias to 30, forager bias from 60
   real days (ADR-008 §e.3). The duration class of age is unchanged.

## Addendum 2026-12-02: real load after the L. niger revision

Point 3 of the 2026-11-28 addendum gives "×120 means 12 mg of sugar per trip", from a real load
of 100 µg. Since the *L. niger* revision (`docs/design/m1-colony-numbers.md` R.1; ADR-008
addendum 2026-11-30, part 1) the real load is 150 µg for sugar and prey
(`packages/data/src/species/lasius_niger.json`, `sugarLoadUgSugar` and `preyLoadUgPrey`), so the
literal ×120 load would be **18 mg** per trip, about 12 × the 1.54 mg body mass. The argument and
the decision (load = real load × k, not ×120) are unchanged. As built k is
`loadMultiplier.sugarRatio` 2 and `preyRatio` 3 in `tuning.json`, so game loads are 300 and 450 µg.
