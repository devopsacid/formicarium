# Tutorial mission and contextual hints (lane UX-T)

Owner request (2026-11-30): "use graphics team to enhance UI/UX, also add hints and tutorial mission."

This file is the content, rules and state model of the tutorial and the hints. The visuals are
specified elsewhere: the hint bubble, coach mark and mission tracker are in
`docs/design/ux-direction.md` §5 (lane UX-A), and the phone and tablet layouts are in
`docs/design/ux-mobile.md` §3 (lane UX-M). Where this file names a component ("tracker card",
"coach mark", "hint bubble", "world pin"), the look comes from those files.

How the names line up with UX-A §5:

| This file | UX-A component or action | Key |
| --- | --- | --- |
| step card (goal, Back, Skip this step, Show me) | the current step of the mission tracker (5.3); "Show me" re-runs the coach mark | `tutorial.m*.goal`, `tutorial.action.*` |
| Leave the tutorial | "Skip tutorial" in the tracker footer and the tutorial hint bubble | `tutorial.action.leave` (text: "Skip tutorial") |
| restart the chapter | "Restart" in the tracker's ⋯ menu | `tutorial.action.restart` |
| a step's `done` text | the `step-complete` state; the hint bubble's `done` state shows `hint.done` | `tutorial.m*.done`, `hint.done` |
| M10 and the end screen | the tracker's `complete` state: "Mission complete", primary Continue, quiet Replay | `tutorial.mission.complete`, `tutorial.action.next`, `tutorial.action.replay` |
| stuck hints | hint bubble (5.1) with a step tag, plus coach mark (5.2) | `tutorial.m*.stuck*` |
| world pin | the canvas-space coach ring for world targets (5.2) | — |
| intro card button | UX-M §2: the first-run card becomes step 0 of the tutorial | `tutorial.intro.play` |

Escape dismisses a visible hint, as UX-A 5.1 says; it counts as `shown`, not `dismissed`. Only
**Got it** dismisses for good.

Binding constraints:

- **No sim code changes.** The tutorial needs two new scenario rows (data, §1.6) and client
  code. It reads only what the client can already see: snapshot aggregate words, world objects,
  the intents the client itself sent and their acks, the camera, and UI events.
- **The tutorial never paints for the player.** It sends exactly one intent of its own, a `pause`
  at the start of each chapter, and that intent is logged like any other. A "Show me" button
  animates a ghost stroke on the canvas (visual only, no intent).
- **Goldens do not change.** The data hash is per scenario: "Adding a scenario never changes
  another scenario's hash" (`packages/data/src/canonical.ts`, ADR-011 §2.3). `trail-toy.flg` and
  the `war-duel` golden keep their hashes.
- All strings in §4 go to `packages/ui/src/i18n/en.ts` and `sk.ts` (frontend lane). This lane
  edits neither.

All the numbers in §1 were measured headless on 2026-11-30 against the current sim
(`createScenarioSim` with the scenario rows of §1.6 passed as objects, seeds 1 to 8 or 1 to 20,
200 ants for the meadow). The measurement scripts were throwaway and are not in the repo; the
"How to re-measure" note in §1.6 says how to repeat them once the rows are in the data.

---

## 1. Tutorial mission

### 1.1 Shape and why

The mission has **two chapters** on **two new scenarios**, played back to back:

| Chapter | Scenario | Steps | Time at 1× | Teaches |
| --- | --- | --- | --- | --- |
| 1. The meadow | `tutorial-meadow` (toy colony, 200 ants, two food piles) | M1 to M10 | about 4 to 5 min | camera, food-trail brush, time and pause, overlays, speed, inspect, no-entry brush, saves |
| 2. The duel | `tutorial-duel` (war, 24 player ants against 16 AI ants) | D1 to D3 | about 1.5 to 4 min | the war panel, the alarm brush in a fight, numbers decide |

Total: about **6 to 8 minutes** at 1×, less when the player uses 3×.

Why these choices and not `trail-toy` and `war-duel`:

1. **`trail-toy` is too big for a first lesson.** Its world is 10 × 10 m and ants walk at 3 cm/s
   (`tuning.json` `ant.speedCmS`). The far piles are 4 m from the nest, two minutes of walking each
   way. The nearby piles are found without help, so a painted trail shows nothing new. The
   meadow is 4 × 3 m, and the berry is 125 cm from the nest (about 42 s of walking).
2. **A painted trail only works while ants are still at the nest.** This was the main finding
   of the measurement. Idle ants leave the nest when they smell a food trail at the entrance
   (`recruitSenseRadiusCm` 5). Once the colony has spread out to search (after about 30 s), a
   fresh trail barely changes anything for minutes. Measured on the meadow with 8 seeds:

   | Stroke from the nest to the berry (default brush: radius 6 cells, strength 200) | Berry loads taken ≥ 10 at | Berry loads taken by 180 s |
   | --- | --- | --- |
   | none (control) | 119 to 171 s, never in 2 of 8 | 7 to 16 |
   | painted at 1 s, clean line | 58.6 to 60.8 s, 8 of 8 | 232 to 245 |
   | painted at 1 s, sloppy line (starts 10 cm off the nest, ends 8 cm off the berry, radius 4) | 57.7 to 61.2 s, 8 of 8 | 175 to 246 |
   | painted at 20 s | 71.3 to 78.4 s, 8 of 8 | 147 to 168 |
   | painted at 60 s (earlier layout, berry 125 cm away, 5 seeds) | ≥ 10 by 120 s in 1 of 5 | — |

   So the chapter **starts paused**, and the player paints before starting time. The renderer
   already shows a stroke preview while paused (`render/src/stroke-preview.ts`). Pausing before
   painting is also a real skill worth teaching.
3. **`war-duel` is an observer scenario** (AI against AI), so it has no brush. The tutorial needs
   the same small arena with colony A under player control.
4. **Even numbers would teach the wrong lesson.** In a 20 against 20 duel a passive player never
   won (12 seeds: A 0, B 10, draw 2), because the AI raids. With **24 against 16**, measured over
   20 seeds with a 300 s limit:

   | Player action | A wins | B wins | Not ended by 300 s | Median end |
   | --- | --- | --- | --- | --- |
   | nothing | 7 | 10 | 3 | about 145 s |
   | one alarm stroke over the fight, 15 s after first contact | 14 | 3 | 3 | about 76 s |

   One alarm stroke doubles the win rate. That is exactly the lesson: alarm brings numbers, and
   numbers win in the open. First contact came 5 to 62 s after time started (median about 20 s).

A one-scenario mission was considered and rejected. A war scenario with a far-away rival would
put the trail lessons and the fight on one map without a reload, but the AI decides when to
attack, so the fight could start in the middle of the camera lesson or never come at all.

Moving between the chapters is an ordinary page reload with new URL parameters, as "New world"
does already. The tutorial state survives it in `localStorage` (§3.3).

### 1.2 Conventions for the step tables

- **Sim s** = sim seconds since the step started, computed from the snapshot tick
  (`tick / 10`). **Play s** = real seconds with the page visible and the sim not paused. Stuck
  timers use play s unless they say sim s.
- `berry` is pile index 1, `crumb` is pile index 0, `entrance` is entrance 0 (§1.6). Pile stock is
  aggregate word `Agg.PILE_AMOUNT_FIRST + i` (8 + i). In toy scenarios it is in food units, and one
  load is 1 unit (`ant.loadUnits`). Positions come from the world objects message.
- **Food stroke**, **no-entry stroke** and **alarm stroke** mean a `brush` intent that the client
  sent with `pheromone` 0, 4 or 2, and that the worker acknowledged (`intentAck`). A refused
  intent (`bad_intent`) does not count.
- Geometry is in cm. The points of a stroke are its `points` array (pu / 256).
  `touches(stroke, P, r)` is true if any point of the stroke is within `r + brushRadiusCm` of P.
  `brushRadiusCm` = `radiusCells × 2`.
- Every step card has **Back** and **Skip this step**. The tracker always has **Leave the
  tutorial**. Back never rewinds the world: it only shows the previous card again, and steps
  that depend on the world are marked "Back: no". Skip marks the step `skipped` and moves on.
- **"Show me"** (on steps with a world action) plays a ghost animation for about 2 s: a translucent
  hand or cursor drawing the intended stroke, or a pulse on the control. No intent is sent.

### 1.3 Chapter 1, the meadow

The world loads with `?scenario=tutorial-meadow&seed=1&tutorial=meadow`. As soon as `ready`
arrives, the tutorial sends `{kind: 'pause', paused: true}`, before the player can act. Autosave
is suspended (§3.6). The intro card is not shown.

| # | Goal text (key) | Teaching point | Starts when | Success (observable on the client) | Stuck hint (key, timer) | Back / skip |
| --- | --- | --- | --- | --- | --- | --- |
| M1 | `tutorial.m1.*`: a colony without a commander | the player nudges, does not command | the first snapshot is shown and the pause is acked | the player presses **Next** | none | Back: no. Skip: yes |
| M2 | `tutorial.m2.*`: look around (pan and zoom) | camera, Fit | M1 done | camera centre moved by ≥ 25 % of the visible width **and** zoom changed by ≥ 30 % from the step start, in any order (`Renderer.setViewListener`) | `tutorial.m2.stuck` (or `.touch`) after 20 play s; pulse the Fit button | Back: yes. Skip: yes |
| M3 | `tutorial.m3.*`: lay a trail from the nest to the berry | brush tool, Food trail, painting | M2 done | since the step started, food strokes that together `touch` the entrance (r 15) **and** the berry (r 15). The strokes may be separate (some ants paint in pieces). | (a) brush tool not chosen after 15 s: `tutorial.m3.stuckTool`, coach mark on the Brush button. (b) a food stroke touches the berry but not the entrance: `tutorial.m3.missNest`. (c) touches the entrance but not the berry: `tutorial.m3.missBerry`. (d) any other food stroke, or 40 s without one: `tutorial.m3.stuck` plus "Show me" | Back: yes. Skip: yes (the chapter then works without the trail lesson; M6 still waits for berry loads and may need its hint) |
| M4 | `tutorial.m4.*`: let time run | pause and play, Space | M3 done | a `pause` intent with `paused: false` is acked (Space, the 1× button or the play button), then the card shows `tutorial.m4.watch` until 12 sim s have passed | `tutorial.m4.stuck` after 15 s; coach mark on 1× | Back: yes, until time has been started. Skip: yes (the tutorial unpauses at 1× for the player) |
| M5 | `tutorial.m5.*`: hide and show the food-trail overlay | overlays (keys 1 to 3), scent is what ants follow | M4 done | the Food overlay is toggled off and then on again (UI event). The step can finish while the berry step's loads are still on their way. | `tutorial.m5.stuck` (or `.touch`) after 15 s; coach mark on the Food overlay toggle | Back: yes. Skip: yes |
| M6 | `tutorial.m6.*`: speed up and wait for the berry | 3× and 10×, recruitment, the trail grows itself | M5 done | berry stock is at least **10 units below** its value when M3 ended **and** the player has sent a `speed` intent with level 3 or 10 at any point in the chapter. If no speed intent comes, the step completes anyway once 20 loads are taken, and the card says `tutorial.m6.doneNoSpeed`. The tracker shows `tutorial.progress.loads` (plural, n = units taken, capped at 10). | `tutorial.m6.stuck` after **90 sim s** since time started with fewer than 3 loads taken; world pin on the berry. **Stale world:** if M3 was skipped or the trail was painted after 30 sim s and fewer than 3 loads are taken after 150 sim s, show the restart offer (§1.5) | Back: no. Skip: yes |
| M7 | `tutorial.m7.*`: inspect an ant | inspect tool, ants act alone on local cues | M6 done | the inspect card opens on an ant (an entity of kind Worker; UI event from the inspect store) | `tutorial.m7.stuck` (or `.touch`) after 25 s; coach mark on Inspect, then a world pin on the trail midpoint | Back: yes. Skip: yes |
| M8 | `tutorial.m8.*`: turn them back with No entry | the no-entry brush, scents fade | M7 done (the inspect card may stay open) | a no-entry stroke that crosses the trail: some point of it is within 15 cm of the segment from the entrance to the berry, and its footprint stays clear of the entrance: every point is at least 20 cm + `brushRadiusCm` from it. Then the card shows `tutorial.m8.watch` for 20 sim s and finishes. | (a) any no-entry stroke with a point closer than 20 cm + `brushRadiusCm` to the entrance: `tutorial.m8.nearNest` right away, as a world pin on that stroke; it does not count. (b) after 30 s without a qualifying stroke: `tutorial.m8.stuck` plus "Show me". | Back: yes, until a stroke counted. Skip: yes |
| M9 | `tutorial.m9.*`: open the Saves panel | saves panel, F5 and F9, autosave | M8 done | the Saves panel opens (UI event), **or** a quicksave or a manual save succeeds (toast event `saved`) | `tutorial.m9.stuck` after 20 s; coach mark on Saves | Back: yes. Skip: yes |
| M10 | `tutorial.m10.*`: the meadow is yours | summary, choice to go on | M9 done (the Saves panel closed) | **On to the duel** starts chapter 2 (§1.4). **Finish here** ends the mission with the end screen (§1.5, variant `meadow`) | none | Back: yes. Skip: not shown |

Notes:

- **No entry measured.** A short line (radius 3 cells) across the trail midpoint at 150 s cut the
  berry intake by about two thirds for 1.5 to 2 minutes (seed 1: 20 loads from 180 to 240 s,
  against 68 without the line), then it recovered as the scent faded
  (`fields.types.noEntry.halfLifeS` 180). That is the lesson, and it does no lasting harm.
- **No entry near the nest is a trap.** A no-entry stroke whose footprint reached to about 10 cm
  of the entrance (centre line from 22 cm out, default radius 12 cm) stopped all deliveries for at
  least 3 minutes in all 5 seeds, because the ants could not get home. Hence the 20 cm footprint
  rule and the `nearNest` hint, which the hint system reuses outside the tutorial (§2,
  `hint.noEntryNest`).
- The crumb is there so that the world is not empty, and as a contrast: unaided, the colony
  empties it within 2 minutes. With a trail painted at the start, the colony takes almost
  nothing from it (0 to 14 units).

### 1.4 Chapter 2, the duel

**On to the duel** sets `tutorial.v1` to chapter `duel`, step D1, and loads
`?scenario=tutorial-duel&seed=1&tutorial=duel`. On `ready` the tutorial sends `pause: true` (the
arena spawns ants close together, so the first clash can come 5 s after play). The war panel
and the colony tint come from the existing war UI; the brush offers Alarm because colony A is
the player's colony.

| # | Goal text (key) | Teaching point | Starts when | Success | Stuck hint | Back / skip |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | `tutorial.d1.*`: rivals | colony A is yours, numbers decide in the open, the war panel | the pause is acked and `WAR_STATE` is RUNNING | **Next** | none | Back: no. Skip: yes |
| D2 | `tutorial.d2.*`: start time, then paint Alarm over the fight | alarm brush, recruitment to a fight | D1 done | an alarm stroke sent after the first moment that colony A's `FIGHTING` word is > 0, with at least one point within 25 cm of an A ant flagged FIGHTING (snapshot entity flag bit 4) or, if the client lacks the entity positions, within 25 cm of the arena centre (the sugar drop). If the war ends first, the step is marked `missed` and D3 is skipped. | (a) time not started after 15 s: `tutorial.d2.stuckPlay`. (b) an alarm stroke before any fight: `tutorial.d2.early` (it does not count). (c) no alarm stroke 15 play s after the first fight: `tutorial.d2.stuck`, coach mark on Alarm, then a world pin on the densest fight. | Back: no. Skip: yes |
| D3 | `tutorial.d3.*`: hold on | repaint alarm, food trail leads and no entry pulls back, speed | D2 done | `WAR_STATE` is ENDED (the war banner shows; the tutorial end screen opens after it, §1.5) **or** 240 sim s since time started in D2 (the tutorial ends with variant `timeout`; the war goes on underneath) | `tutorial.d3.stuck` once, after 45 play s, if no alarm stroke came after D2's | Back: no. Skip: yes (goes to the end screen with variant `skipped`) |

The war banner (`war.banner.*`) shows first, as in any war. Its **Keep watching** and **New
battle** buttons are replaced in tutorial mode by one **Continue** button (`tutorial.action.next`),
which opens the end screen.

### 1.5 Success, failure and the end screen

There is no failing the tutorial; there are only outcomes, each with a lesson.

| Outcome | When | End screen title and body | Buttons |
| --- | --- | --- | --- |
| `win` | the duel ends with `WAR_WINNER` = 0 | `tutorial.end.title` + `tutorial.end.win` | Start a war (menu, `war-symmetric`), Play the trail toy, Close |
| `loss` | `WAR_WINNER` = 1 | `tutorial.end.title` + `tutorial.end.loss` | Try the duel again (seed + 1), Start a war, Close |
| `draw` | `WAR_WINNER` = 255 with `WAR_STATE` ENDED | `tutorial.end.title` + `tutorial.end.draw` | Try the duel again, Start a war, Close |
| `timeout` | D3 reached 240 sim s | `tutorial.end.title` + `tutorial.end.timeout` | Keep watching (closes the screen, the war goes on, tutorial mode off), Start a war, Close |
| `meadow` | Finish here at M10 | `tutorial.end.titleMeadow` + `tutorial.end.meadow` | Play the duel later (sets status `done-meadow`, the menu shows "Continue the tutorial"), Play the trail toy, Close |
| `skipped` | D3 skipped, or D2 `missed` and the war over | `tutorial.end.title` + `tutorial.end.skipped` | as `win` |

Every end screen also lists **what you learned** (`tutorial.end.learned.*`, three lines; the duel
line only after chapter 2), and a footer `tutorial.end.hintsNote` with the tips switch
(§2.3). **Close** leaves the current world running without tutorial mode. **Play the trail
toy** and **Start a war** go through the normal "New world" path without its confirm dialog;
leaving a tutorial run never asks, because there is nothing to lose.

**Restart offer (stale meadow).** `tutorial.stale.*`, shown as a card, not as a hint:
**Restart the meadow** reloads chapter 1 at step M3 with the same seed (the world starts paused
again, and the camera and brush steps already done stay done). **Carry on** dismisses it once;
M6 then completes on 10 loads with no deadline.

**Problems.** A worker error, a render error or a load refusal closes the tracker and suspends
the tutorial (status `suspended`); the existing problem panel takes over. The menu then offers
"Continue the tutorial", which restarts the current chapter at its first unfinished step on a
fresh world.

### 1.6 Scenario data (two new rows, no code)

`packages/data/src/scenarios.json`, appended after `bench-20k`:

```json
{
  "id": "tutorial-meadow",
  "worldWidthCm": 400,
  "worldHeightCm": 300,
  "colonyCount": 1,
  "antCount": 200,
  "capacityAnts": 1024,
  "spawn": { "mode": "nest", "scatterRadiusCm": 0 },
  "entrances": [{ "xCm": 120, "yCm": 150, "colony": 0 }],
  "foodPiles": [
    { "xCm": 165, "yCm": 170, "radiusCm": 8, "amountUnits": 150, "qualityQ8": 230 },
    { "xCm": 230, "yCm": 90, "radiusCm": 10, "amountUnits": 1500, "qualityQ8": 255 }
  ]
}
```

Pile 0 is the crumb (49 cm from the nest) and pile 1 is the berry (125 cm). All coordinates are
even (on 2 cm field cells). 1,500 units is more than a player can drain in the tutorial
(about 490 by 360 s at 1× with a good trail), so the berry never runs out mid-lesson.

`packages/data/src/scenarios-war.json`, appended after `war-bench-10k`:

```json
{
  "id": "tutorial-duel",
  "worldWidthCm": 200,
  "worldHeightCm": 120,
  "colonyCount": 2,
  "antCount": 40,
  "capacityAnts": 128,
  "spawn": { "mode": "scatter", "scatterRadiusCm": 14 },
  "entrances": [
    { "xCm": 80, "yCm": 60, "colony": 0 },
    { "xCm": 120, "yCm": 60, "colony": 1 }
  ],
  "foodPiles": [{ "xCm": 100, "yCm": 60, "radiusCm": 6, "amountUnits": 300, "qualityQ8": 255 }],
  "war": {
    "control": ["player", "ai"],
    "colonies": [
      { "profile": "lasius_niger", "ants": 24 },
      { "profile": "lasius_niger", "ants": 16 }
    ],
    "arena": true
  }
}
```

It is the `war-duel` layout with the player in charge of colony A and the numbers 24 against 16.
It satisfies the ADR-011 §2.2 validator: `antCount` equals 24 + 16, `capacityAnts` covers it
(`reinforceMaxCount` is 0), and it is not an `X-watch` id, so the twin rule does not apply.

**Client tables (frontend lane, `packages/app/src/client/scenario-table.ts`):**

- Add `{ id: 'tutorial-meadow', capacity: 1024 }` to `SCENARIO_TABLE`, and
  `{ id: 'tutorial-duel', capacity: 128, colonyCount: 2, observer: false, app: false }` to
  `WAR_SCENARIO_TABLE`. The scenario-table test keeps both equal to the data.
- Both ids must be accepted by `?scenario=` (`KNOWN_SCENARIOS`) but **not offered in the World
  menu**. Suggested: a `TUTORIAL_SCENARIOS` list that `KNOWN_SCENARIOS` includes and the menu
  filters out.
- Labels `world.scenario.tutorial-meadow` and `world.scenario.tutorial-duel` (§4) are for the save
  rows and the Debug panel.

**What changes and what does not:** no sim code, no tuning, no `war.json`. The goldens
(`trail-toy.flg`, the `war-duel` golden) keep their hashes. The emergence gate and `fm war` gates
do not read these rows. `fm war` refuses `tutorial-duel` because it has a player colony; that is
intended.

**How to re-measure once the rows are in:** `pnpm fm first-delivery tutorial-meadow --seeds 8`
gives the unaided first delivery. For the painted-trail and duel numbers, run `fm run --scenario
tutorial-meadow --seed N --ticks 1800 --script s.json` with a script holding one brush intent
(`pheromone` 0, `radiusCells` 6, `strength` 200, a line of 25 points from (120, 150) to
(230, 90) cm in pu, tick 10), and read pile 1 from the final world. For the duel, use a
`tweak` hook as `war.ts` does, or a script with an alarm stroke at (100, 60).

---

## 2. Contextual hints

### 2.1 What a hint is

A hint is one short line (at most about 140 characters in English) with an optional anchor. It
shows in a hint bubble (UX-A), at most one at a time. It has **Got it** (dismiss for good) and a
small **Turn off tips** link. It hides by itself after 12 s if the player does nothing; that
counts as `shown`, not `dismissed`.

### 2.2 Trigger rules

All timers count **play s** (visible page, not paused) unless they say sim s. "Learned" means the
player did the thing before the hint fired; the hint then retires for good without ever showing.
Completing tutorial chapter 1 retires every hint marked **T1**, and chapter 2 retires those
marked **T2**.

| Id | Priority | Scenario | Trigger | Retires (learned) when | Anchor | Key |
| --- | --- | --- | --- | --- | --- | --- |
| `tutorialOffer` | 3 | toy | 180 play s in any toy scenario; the tutorial status is `never`; the intro card was dismissed without playing | the tutorial is started | World menu control `world.tutorial` | `hint.tutorialOffer` |
| `zoomIn` | 3 | any | 45 play s at a zoom where an ant is smaller than 2 px; no zoom change since load | any zoom change of ≥ 30 % (**T1**) | canvas, bottom centre | `hint.zoomIn` / `.touch` |
| `brushFirst` | 2 | toy | 60 play s without any food stroke | first food stroke (**T1**) | Brush button `tools.brush` | `hint.brushFirst` |
| `trailFromNest` | 2 | toy | a food stroke that touches no own entrance (r 15 cm), at most once per run | 3 food strokes in a row that start at an entrance | world pin at the stroke's first point | `hint.trailFromNest` |
| `paintEarly` | 3 | toy | in a fresh world (tick < 300), still paused or under 10 sim s, and no food stroke yet | first food stroke before 30 sim s (**T1**) | Brush button | `hint.paintEarly` |
| `speedUp` | 3 | toy, war | 180 play s at 1× without any speed intent | any speed intent with level 3 or 10 (**T1**) | 3× button `time.speed3` | `hint.speedUp` |
| `overlays` | 4 | toy | 240 play s without toggling an overlay | any overlay toggle (**T1**) | overlay legend `overlay.legend` | `hint.overlays` |
| `inspect` | 4 | toy | 300 play s without opening an inspect card | an inspect card opens (**T1**) | Inspect button `tools.inspect` | `hint.inspect` / `.touch` |
| `noEntryNest` | 1 | toy, war | a no-entry stroke with a point closer than 20 cm + `brushRadiusCm` to an own entrance; at most once per run | never (it is a warning) | world pin at that point | `hint.noEntryNest` |
| `pileEmpty` | 3 | toy | a pile's stock word falls from > 0 to 0, and it is on screen; once per run | never | world pin at the pile | `hint.pileEmpty` |
| `saveFirst` | 4 | any non-tutorial | 300 play s, and the player has never saved by hand (no `saved` toast for quick or manual slots, ever) | the first manual or quicksave (**T1**: opening the panel in M9 counts) | Saves button `saves.open` | `hint.saveFirst` |
| `quickload` | 4 | any | right after the first quicksave toast, ever | the first F9 | Saves button | `hint.quickload` |
| `lang` | 3 | any | first visit; the locale was detected, not chosen; a browser language is the other locale's (`sk` or `cs` while in EN, `en` while in SK) | the player picks a language | Language control `lang.group` | `hint.lang` |
| `warFirst` | 2 | played war | the first played war, 3 play s after `WAR_STATE` turns RUNNING | **T2** | war panel `war.panel` | `hint.warFirst` |
| `warAlarm` | 1 | played war | colony A `FIGHTING` > 0 for 10 sim s and no alarm stroke in this war | an alarm stroke in any war (**T2**) | Alarm brush button `brush.alarm` | `hint.warAlarm` |
| `warLosing` | 2 | played war | A `ALIVE` < 2/3 of B `ALIVE`, and A has lost ≥ 20 % of `START_ANTS`, for 20 sim s; once per war | never | war panel | `hint.warLosing` (plural on n = A alive) |
| `warRaid` | 1 | played war | A `NEST_STATE` turns UNDER_ATTACK; once per war | never | world pin at A's entrance | `hint.warRaid` |
| `warBreached` | 0 | played war | A `NEST_STATE` turns BREACHED; once per war | never | world pin at A's entrance | `hint.warBreached` |
| `warObserver` | 4 | watched war | the first watched war, 5 play s after RUNNING | the player uses the A/B overlay switch | A/B switch `war.overlayColony` | `hint.warObserver` |

Nest view, the blueprint tool and founding have their own banners and field-guide notes
(M2-F-N). They get no hints until M2's sim lands; the registry has room for them (§3.2).

### 2.3 Limits

- **One at a time.** A new hint never replaces a visible one, except priority 0 or 1 (a warning),
  which replaces any visible hint of a lower priority. The replaced hint counts as `shown`.
- **Cooldown.** At least **90 play s** between two hints of priority 2 to 4. Priority 0 and 1
  ignore the cooldown but are themselves once per war or run.
- **Budget.** At most **4 hints of priority 2 to 4 per page load**. Warnings (0, 1) do not count.
- **Never repeat a dismissed hint.** **Got it** puts the id into `dismissed` for good. A hint that
  hid by itself can come back at most twice in total, at least 10 play min apart.
- **Queue.** When several triggers fire, the lowest priority number wins, then the order of the
  table above. The others wait; a waiting trigger that is no longer true is dropped.
- **Quiet moments.** No hint (not even warnings, except `warBreached`) while any of these is open:
  the tutorial tracker (tutorial mode owns all guidance), the intro card, the new-world confirm
  dialog, the Saves panel, the run-end banner, the war banner, a problem panel, or a toast younger
  than 4 s. Also none during the first 10 play s after load. Triggers keep counting.
- **Tips off.** Tools panel → `hint.settings.toggle` (a checkbox, default on), stored in
  `formicarium.hints.v1`. Off hides every hint, including warnings. **Turn off tips** in a bubble
  sets the same switch. `hint.settings.reset` clears `dismissed` and `shown`.
- **Storage missing** (private mode): hints work for the page load from memory; nothing persists.

### 2.4 Placement

Anchors are of two kinds; UX-A draws the bubble and UX-M decides how it docks on a phone.

- **Control anchor:** `{ kind: 'control', id }`, where `id` is one of the anchor ids in the
  table (`tools.brush`, `brush.food`, `brush.noEntry`, `brush.alarm`, `tools.inspect`,
  `time.play`, `time.speed3`, `overlay.legend`, `overlay.food`, `saves.open`, `war.panel`,
  `war.overlayColony`, `lang.group`, `world.tutorial`, `view.reset`). The frontend maps each id
  to its element. If the element is hidden (a collapsed panel, a phone drawer), the bubble
  anchors to the control that opens it: the Tools toggle, or the war panel's folded line.
- **World anchor:** `{ kind: 'world', at }` where `at` is `entrance:<i>`, `pile:<i>`,
  `point:<xCm>,<yCm>`, or `colonyNest:<c>` (the first entrance of colony c). The pin follows the
  camera. When the point is off screen, the pin sits at the screen edge, pointing towards it
  (the spec §11 alert style), and tapping it centres the camera there.
- **Free:** `{ kind: 'free' }`, bottom centre above the time bar.

---

## 3. State model (for frontend-dev)

Plain TypeScript, no framework assumptions. Everything here lives on the main thread in `ui` and
`app`. Nothing goes to the worker except the one `pause` intent per chapter.

### 3.1 Mission and steps

```ts
export type ChapterId = 'meadow' | 'duel';
export type StepId =
  | 'm1' | 'm2' | 'm3' | 'm4' | 'm5' | 'm6' | 'm7' | 'm8' | 'm9' | 'm10'
  | 'd1' | 'd2' | 'd3';
export type StepStatus = 'pending' | 'active' | 'done' | 'skipped' | 'missed';
export type Outcome = 'win' | 'loss' | 'draw' | 'timeout' | 'meadow' | 'skipped';

export interface ChapterDef {
  id: ChapterId;
  scenario: 'tutorial-meadow' | 'tutorial-duel';
  seed: number;                       // 1; "Try the duel again" uses lastSeed + 1
  steps: readonly StepDef[];
}

export interface StepDef {
  id: StepId;
  keys: { title: MessageKey; goal: MessageKey; goalTouch?: MessageKey; done?: MessageKey };
  back: boolean;                      // Back offered while this step is active
  showMe?: GhostId;                   // ghost animation, visual only
  /** Pure: given the facts, is the step complete? */
  success(f: TutorialFacts, s: StepRuntime): boolean;
  /** Pure: which stuck hint to show now, if any (the controller shows each at most once). */
  stuck(f: TutorialFacts, s: StepRuntime): MessageKey | null;
  /** Optional: an anchor for the coach mark while the step is active. */
  anchor?: Anchor;
}

/** Facts the controller collects; all of them are observable on the client. */
export interface TutorialFacts {
  tick: number;                       // snapshot tick
  paused: boolean;
  speed: 1 | 3 | 10;
  playMs: number;                     // since load: page visible and not paused
  camera: { cx: number; cy: number; zoom: number; viewWcm: number };
  tool: 'pan' | 'brush' | 'inspect' | 'blueprint';
  brushType: number;                  // PheromoneType
  overlays: readonly number[];
  pileStock: readonly number[];       // Agg 8 + i
  entrances: readonly { x: number; y: number; colony: number }[]; // cm
  piles: readonly { x: number; y: number; r: number }[];          // cm
  strokes: readonly AckedStroke[];    // acked brush intents of this run, in order
  speedIntents: readonly { level: 1 | 3 | 10; tick: number }[];
  inspectOpen: { kind: number } | null;
  savesPanelOpen: boolean;
  savedToasts: number;                // quick or manual saves this run
  war: WarPanel | null;               // readWarPanel; null if WAR_STATE is NONE
  ui: { overlayToggles: readonly { type: number; on: boolean; playMs: number }[] };
}

export interface AckedStroke {
  pheromone: number;
  radiusCm: number;
  points: readonly number[];          // cm, x0, y0, x1, y1, ...
  tick: number;                       // from the ack
  playMs: number;
}

export interface StepRuntime {
  startedTick: number;
  startedPlayMs: number;
  /** Step-local memory, e.g. the berry stock at M3's end, the tick of the first fight. */
  memo: Record<string, number>;
  shownStuck: readonly MessageKey[];
}
```

The controller:

```
idle ──start(chapter)──▶ loading ──ready + pause acked──▶ running(step)
running(step) ──success──▶ running(next) … ──last step──▶ ending(outcome) ──close──▶ idle
running ──skip──▶ running(next)          running ──back──▶ running(prev)   (if step.back)
running ──leave (confirmed)──▶ idle      (status 'left'; world keeps running)
running ──load a save / problem──▶ idle  (status 'suspended')
running(m10) ──"On to the duel"──▶ loading(duel)   (page reload)
```

Rules:

- The controller evaluates `success` and `stuck` at most 4 times a second (on the HUD's status
  rate), never per frame.
- On success it shows the step's `done` text for 2.5 s (or until **Next**), then activates the
  next step. Steps without `done` text advance at once.
- A step that is already true when it starts (for example the player toggled the overlay
  during M4) completes at once, with its `done` text.
- `missed` is only used by D2 (the war ended before an alarm stroke).

### 3.2 Hint registry

```ts
export type HintId =
  | 'tutorialOffer' | 'zoomIn' | 'brushFirst' | 'trailFromNest' | 'paintEarly' | 'speedUp'
  | 'overlays' | 'inspect' | 'noEntryNest' | 'pileEmpty' | 'saveFirst' | 'quickload' | 'lang'
  | 'warFirst' | 'warAlarm' | 'warLosing' | 'warRaid' | 'warBreached' | 'warObserver';

export type Anchor =
  | { kind: 'control'; id: string }
  | { kind: 'world'; at: string }      // 'entrance:0' | 'pile:1' | 'point:x,y' | 'colonyNest:0'
  | { kind: 'free' };

export type HintScope = 'toy' | 'playedWar' | 'watchedWar' | 'any' | 'nonTutorial';

export interface HintDef {
  id: HintId;
  priority: 0 | 1 | 2 | 3 | 4;        // 0 = most urgent
  scope: readonly HintScope[];
  key: MessageKey;
  keyTouch?: MessageKey;
  /** Count for plural() messages, from the facts (warLosing: A alive). */
  count?(f: HintFacts): number;
  vars?(f: HintFacts): Record<string, string | number>;
  /** Pure: is the trigger true now? `m` is per-hint memory kept by the engine. */
  trigger(f: HintFacts, m: HintMemo): boolean;
  /** Pure: has the player shown they know this? Retires the hint for good. */
  learned?(f: HintFacts): boolean;
  /** Per run (page load) or per war. Undefined = no limit beyond the global rules. */
  oncePer?: 'run' | 'war';
  anchor(f: HintFacts): Anchor;
  retiredByChapter?: ChapterId;       // T1 = 'meadow', T2 = 'duel'
  autoHideMs?: number;                // default 12000
}

/** HintFacts = TutorialFacts plus a few cross-run bits from storage. */
export interface HintFacts extends TutorialFacts {
  scenario: string;
  warMode: 'none' | 'played' | 'watched';
  tutorialStatus: TutorialStatus;
  localeChosen: boolean;
  browserLanguages: readonly string[];
  everSavedByHand: boolean;
  everQuickloaded: boolean;
  antPx: number;                      // ant length on screen at the current zoom
  modalOpen: boolean;                 // any of the quiet-moment surfaces of §2.3
}
```

Engine (pure function of facts, memo and the stored state):
`nextHint(facts, stored, session) -> { show?: HintId; retire: HintId[] }`, plus
`onDismiss(id)`, `onAutoHide(id)` and `onTipsOff()`. Unit-test it without a DOM.

### 3.3 Persistence keys (`localStorage`, all JSON, all optional)

| Key | Shape | Notes |
| --- | --- | --- |
| `formicarium.tutorial.v1` | `{ status: TutorialStatus, chapter: ChapterId, step: StepId, steps: Record<StepId, StepStatus>, duelSeed: number, outcome?: Outcome, updatedAt: number }` | `TutorialStatus` = `'never' \| 'running' \| 'done-meadow' \| 'done' \| 'left' \| 'suspended'`. Written on every step change. |
| `formicarium.hints.v1` | `{ enabled: boolean, dismissed: HintId[], shown: Record<HintId, { count: number, lastPlayMs: number }>, retired: HintId[], everSavedByHand: boolean, everQuickloaded: boolean }` | `lastPlayMs` is the total play time across visits, kept in the same object as `playMsTotal`. |
| `formicarium.intro.dismissed.v1` | existing | Unchanged. "Play the tutorial" on the intro card also sets it. |
| `formicarium.locale.v1` | existing | `lang` hint: "chosen" means this key was written by a pick, not by detection. If the code cannot tell today, add `{ chosen: true }` handling or a sibling key `formicarium.locale.chosen.v1`. |

Unavailable or full storage: everything works for the page load; the tutorial then cannot survive
the reload into chapter 2, so **On to the duel** carries the state in the URL instead
(`&tutorial=duel&step=d1`). The URL wins over storage when both are present.

### 3.4 URL parameter

`tutorial=meadow|duel` (and optionally `step=<StepId>` for the restart offer and e2e). The world
params parser ignores unknown values. `worldSearch()` (New world) **removes** `tutorial` and
`step`, so the menu never starts a tutorial by accident. `tutorial` is accepted only together with
the matching scenario id; any other combination is ignored (no tutorial mode).

### 3.5 Starting the mission

| Entry | Where | What it does |
| --- | --- | --- |
| Intro card | a second button, `tutorial.intro.play` with `{minutes}` = 7, next to `intro.dismiss` | sets the intro dismissed, writes `status: 'running', chapter: 'meadow', step: 'm1'`, navigates to the meadow URL. No confirm (the world is seconds old). |
| World menu | a button `tutorial.menu.start` under New world; it reads `tutorial.menu.continue` when the status is `running`, `done-meadow`, `left` or `suspended`, and offers `tutorial.menu.restart` beside it | goes through the New world path: autosave of the current non-tutorial run first (existing behaviour), the confirm dialog if the run is older than 1 min (existing rule), then the tutorial URL. **Continue** starts the stored chapter at its first unfinished step on a fresh world. |
| New world | the scenario select does **not** list the tutorial scenarios | — |
| End screen | Try the duel again | duel URL with `seed` = `duelSeed + 1` |

### 3.6 Saves, autosave and replay logs during the tutorial

- **Autosave is off** in tutorial mode, both the 5-minute timer and the save before New world.
  Otherwise the tutorial would overwrite the player's real autosaves. The autosave switch in the
  panel shows its stored value but is not acted on; the panel shows `tutorial.saves.note`.
- **Manual and quick saves are allowed.** Step M9 only requires opening the panel, because F5
  would overwrite an existing quicksave. Its text says so.
- **Loading a save** (F9, the panel, an import) leaves tutorial mode: status `suspended`, and the
  loaded run plays as normal, with no tracker. A save made in a tutorial run loads as an ordinary
  `tutorial-meadow` or `tutorial-duel` world. The tutorial state is not in the save file, and the
  save format does not change.
- **Replay logs.** A tutorial run is an ordinary run. Its log holds the tutorial's start `pause`
  intent and the player's intents. Export log works; `pnpm fm replay` reproduces it exactly. The
  tutorial overlay is not in the log.
- **Speed.** The tutorial never changes the speed by itself, except when M4 is skipped (it then
  unpauses at 1×). Pausing during any step is always allowed; timers that count play s stop while
  paused.

### 3.7 Input modes

The goal texts have `.touch` variants where the gesture differs. The frontend picks the touch text
when the last pointer event was `pointerType: 'touch'`, or else when
`matchMedia('(pointer: coarse)')` matches. Keyboard shortcuts (B, I, 1, Space, F5) are named only
in the mouse texts.

---

## 4. Player-facing strings (en and sk)

House style: informal "ty" in Slovak, as in `sk.ts`. Plural messages are `one|other` in English
and `one|few|many` in Slovak (`plural()`). Field-guide flavour where it fits, never more than two
short sentences per card body.

Glossary additions for the top of `sk.ts` (all TODO(sk-review)): tutorial → tutoriál; tip
(hint) → tip; berry → bobuľa; crumb → omrvinka; step → krok; recruitment → nábor.

### 4.1 Entry points, tracker, actions

| Key | en | sk |
| --- | --- | --- |
| `tutorial.intro.play` | Play the tutorial ({minutes} min) | Zahrať tutoriál ({minutes} min) |
| `tutorial.menu.start` | Play the tutorial | Zahrať tutoriál |
| `tutorial.menu.continue` | Continue the tutorial | Pokračovať v tutoriáli |
| `tutorial.menu.restart` | Start the tutorial again | Začať tutoriál odznova |
| `tutorial.tracker.label` | Tutorial | Tutoriál |
| `tutorial.tracker.step` | Step {n} of {total} | Krok {n} z {total} |
| `tutorial.chapter.meadow` | The meadow | Lúka |
| `tutorial.chapter.duel` | The duel | Súboj |
| `tutorial.action.next` | Next | Ďalej |
| `tutorial.action.back` | Back | Späť |
| `tutorial.action.skip` | Skip this step | Preskočiť krok |
| `tutorial.action.showMe` | Show me | Ukáž mi |
| `tutorial.action.leave` | Skip tutorial | Preskočiť tutoriál |
| `tutorial.action.restart` | Restart | Začať znova |
| `tutorial.action.replay` | Replay | Hrať znova |
| `tutorial.mission.complete` | Mission complete | Misia splnená |
| `tutorial.leave.title` | Leave the tutorial? | Opustiť tutoriál? |
| `tutorial.leave.body` | The world stays open for you to play. You can start the tutorial again from the World menu. | Svet ti zostane otvorený na hranie. Tutoriál môžeš znova spustiť v ponuke Svet. |
| `tutorial.leave.confirm` | Leave | Opustiť |
| `tutorial.leave.cancel` | Stay | Zostať |
| `tutorial.progress.loads` | {n} load from the berry so far\|{n} loads from the berry so far | Zatiaľ {n} náklad z bobule\|Zatiaľ {n} náklady z bobule\|Zatiaľ {n} nákladov z bobule |
| `tutorial.saves.note` | Autosave rests during the tutorial, so your own autosaves stay as they are. | Počas tutoriálu sa automaticky neukladá, takže tvoje automatické uloženia zostanú, ako sú. TODO(sk-review) |
| `world.scenario.tutorial-meadow` | Tutorial: the meadow | Tutoriál: lúka |
| `world.scenario.tutorial-duel` | Tutorial: the duel | Tutoriál: súboj |

### 4.2 Chapter 1, the meadow

| Key | en | sk |
| --- | --- | --- |
| `tutorial.m1.title` | A colony without a commander | Kolónia bez veliteľa |
| `tutorial.m1.goal` | No ant gives orders. Each one follows scent and a few simple rules, and you can only nudge them, with scent. Time is stopped while you look around. | Žiadny mravec nevydáva rozkazy. Každý sleduje pach a pár jednoduchých pravidiel a ty ich môžeš len popchnúť, tiež pachom. Kým sa rozhliadaš, čas stojí. |
| `tutorial.m2.title` | Look around | Rozhliadni sa |
| `tutorial.m2.goal` | Drag to move the view and use the wheel to zoom in on the nest. | Ťahaním posúvaj pohľad a kolieskom si priblíž mravenisko. |
| `tutorial.m2.goal.touch` | Drag with one finger to move the view, and pinch to zoom in on the nest. | Jedným prstom posúvaj pohľad, roztiahnutím dvoch prstov si priblíž mravenisko. |
| `tutorial.m2.stuck` | Try the wheel over the nest, or the plus and minus keys. Fit shows the whole meadow again. | Skús koliesko nad mraveniskom alebo klávesy plus a mínus. Tlačidlo Celok ukáže znova celú lúku. |
| `tutorial.m2.stuck.touch` | Put two fingers on the screen and spread them apart. Fit shows the whole meadow again. | Polož na obrazovku dva prsty a roztiahni ich. Tlačidlo Celok ukáže znova celú lúku. |
| `tutorial.m2.done` | The ring is the nest. Up and to the right lies a ripe berry: for a 4 mm ant, about 300 body lengths away. | Krúžok je mravenisko. Vpravo hore leží zrelá bobuľa: pre 4 mm mravca asi 300 dĺžok tela ďaleko. |
| `tutorial.m3.title` | Lay a trail | Polož stopu |
| `tutorial.m3.goal` | Pick the Brush (B), keep Food trail, and paint a line from the nest to the berry. | Vyber Štetec (B), nechaj Potravnú stopu a nakresli čiaru z mraveniska k bobuli. |
| `tutorial.m3.goal.touch` | Tap Brush, keep Food trail, and draw a line from the nest to the berry. | Ťukni na Štetec, nechaj Potravnú stopu a nakresli čiaru z mraveniska k bobuli. |
| `tutorial.m3.stuckTool` | The Brush is in the Tools panel. | Štetec nájdeš v paneli Nástroje. |
| `tutorial.m3.missNest` | Start right on the nest: the ants waiting inside pick up the scent there. | Začni priamo na mravenisku: mravce, čo čakajú vnútri, zachytia pach práve tam. |
| `tutorial.m3.missBerry` | Carry the line all the way to the berry. | Doveď čiaru až k bobuli. |
| `tutorial.m3.stuck` | One line from the nest to the berry is enough. Press Show me to see it drawn. | Stačí jedna čiara z mraveniska k bobuli. Stlač Ukáž mi a uvidíš ju nakreslenú. |
| `tutorial.m3.done` | A forager that finds food lays this scent on her way home. Today you laid it for her. | Zberačka, ktorá nájde potravu, kladie tento pach cestou domov. Dnes si ho položil za ňu. TODO(sk-review) |
| `tutorial.m4.title` | Let time run | Pusti čas |
| `tutorial.m4.goal` | Press Space or 1× to start time. | Stlač medzerník alebo 1× a spusti čas. |
| `tutorial.m4.goal.touch` | Tap 1× to start time. | Ťukni na 1× a spusti čas. |
| `tutorial.m4.watch` | Watch the entrance: ants that smell your trail come out and follow it. | Sleduj vchod: mravce, ktoré zacítia tvoju stopu, vychádzajú a idú po nej. |
| `tutorial.m4.stuck` | The time controls are at the bottom. Space also pauses and resumes. | Ovládanie času je dole. Medzerník tiež pozastaví a znova spustí čas. |
| `tutorial.m5.title` | See the scents | Pozri sa na pachy |
| `tutorial.m5.goal` | Ants smell their way. Press 1 to hide the food-trail scent, then 1 again to show it. | Mravce sa riadia čuchom. Stlač 1 a skry pach potravnej stopy, potom znova 1 a ukáž ho. |
| `tutorial.m5.goal.touch` | Ants smell their way. Tap Food under Pheromones to hide the scent, then tap it again. | Mravce sa riadia čuchom. Ťukni na Potrava pri feromónoch a skry pach, potom ťukni znova. |
| `tutorial.m5.stuck` | The pheromone list sits by the view: Food, Home and No entry. | Zoznam feromónov je pri pohľade: Potrava, Domov a Zákaz vstupu. |
| `tutorial.m5.done` | Home leads ants back to the nest; Food leads them out to food. | Domov vedie mravce späť do mraveniska, Potrava ich vedie von k potrave. |
| `tutorial.m6.title` | Speed up | Zrýchli |
| `tutorial.m6.goal` | Press 3× and wait for the first loads from the berry. Space pauses at any time. | Stlač 3× a počkaj na prvé náklady z bobule. Medzerník kedykoľvek pozastaví čas. |
| `tutorial.m6.goal.touch` | Tap 3× and wait for the first loads from the berry. | Ťukni na 3× a počkaj na prvé náklady z bobule. |
| `tutorial.m6.stuck` | Is the line broken? Paint over it again, from the nest to the berry. | Je čiara prerušená? Pretiahni ju znova, od mraveniska k bobuli. |
| `tutorial.m6.done` | Every ant that brings food home lays scent too, so a good trail grows stronger by itself. That is recruitment. | Každý mravec, ktorý donesie potravu domov, tiež kladie pach, takže dobrá stopa silnie sama. To je nábor. TODO(sk-review) |
| `tutorial.m6.doneNoSpeed` | The berry is flowing in. Next time, try 3× or 10× to wait less. | Bobuľa tečie domov. Nabudúce skús 3× alebo 10× a čakaj kratšie. |
| `tutorial.m7.title` | Meet a forager | Zoznám sa so zberačkou |
| `tutorial.m7.goal` | Pick Inspect (I) and click an ant on the trail. | Vyber Skúmať (I) a klikni na mravca na stope. |
| `tutorial.m7.goal.touch` | Tap Inspect, then tap an ant on the trail. | Ťukni na Skúmať a potom na mravca na stope. |
| `tutorial.m7.stuck` | Zoom in first: ants are small. Any ant will do. | Najprv si priblíž pohľad: mravce sú malé. Poslúži hocijaký. |
| `tutorial.m7.stuck.touch` | Pinch to zoom in first: ants are small. Any ant will do. | Najprv si dvoma prstami priblíž pohľad: mravce sú malé. Poslúži hocijaký. |
| `tutorial.m7.done` | She knows only what is under her antennae. Nobody sees the whole plan, except you. | Vie len to, čo má pod tykadlami. Celý plán nevidí nikto, iba ty. |
| `tutorial.m8.title` | Turn them back | Otoč ich |
| `tutorial.m8.goal` | Choose No entry and paint a short line across the trail, halfway to the berry. | Vyber Zákaz vstupu a nakresli krátku čiaru naprieč stopou, v polovici cesty k bobuli. |
| `tutorial.m8.nearNest` | Not so close to the nest: No entry there keeps your own ants from getting home. | Nie tak blízko mraveniska: zákaz vstupu tam nepustí tvoje mravce domov. |
| `tutorial.m8.stuck` | No entry is next to Food trail under Pheromone. Paint across the trail, away from the nest. | Zákaz vstupu je vedľa Potravnej stopy pri feromónoch. Kresli naprieč stopou, ďalej od mraveniska. |
| `tutorial.m8.watch` | See how they turn at your line? It fades in a few minutes, and the trail fills up again. | Vidíš, ako sa pri čiare otáčajú? O pár minút vyprchá a stopa sa znova zaplní. |
| `tutorial.m8.done` | Use No entry to close a path, or to pull ants back from danger. | Zákazom vstupu zatvoríš cestu alebo stiahneš mravce z nebezpečenstva. |
| `tutorial.m9.title` | Keep your colony | Ulož si kolóniu |
| `tutorial.m9.goal` | Open Saves to see your saved games. F5 quicksaves (over your last quicksave) and F9 loads it back. | Otvor Uloženia a pozri si uložené hry. F5 rýchlo uloží (prepíše posledné rýchle uloženie) a F9 ho načíta. |
| `tutorial.m9.goal.touch` | Open Saves to see your saved games. | Otvor Uloženia a pozri si uložené hry. |
| `tutorial.m9.stuck` | Saves is the button with the slots, next to the World menu. | Uloženia sú tlačidlo so slotmi vedľa ponuky Svet. TODO(sk-review) |
| `tutorial.m9.done` | The game also saves by itself every 5 minutes of play, though not during the tutorial. | Hra sa sama ukladá každých 5 minút hrania, len nie počas tutoriálu. |
| `tutorial.m10.title` | The meadow is yours | Lúka je tvoja |
| `tutorial.m10.goal` | You moved a colony with nothing but scent. Next comes a rival colony and a short fight. | Pohol si kolóniou iba pomocou pachu. Teraz príde súperova kolónia a krátka bitka. TODO(sk-review) |
| `tutorial.m10.toDuel` | On to the duel | Ďalej na súboj |
| `tutorial.m10.finish` | Finish here | Tu skončiť |

### 4.3 Chapter 2, the duel

| Key | en | sk |
| --- | --- | --- |
| `tutorial.d1.title` | Rivals | Súperi |
| `tutorial.d1.goal` | Two colonies, one sugar drop between them. Yours is colony A. In the open, numbers decide: where more of your ants meet fewer of theirs, you win. | Dve kolónie a medzi nimi kvapka cukru. Tvoja je kolónia A. Na otvorenom rozhodujú počty: kde sa viac tvojich mravcov stretne s menej nepriateľskými, vyhrávaš. |
| `tutorial.d2.title` | Call for help | Zavolaj pomoc |
| `tutorial.d2.goal` | Start time. When the ants clash, choose Alarm and paint over the fight. | Spusti čas. Keď sa mravce zrazia, vyber Poplach a nakresli ho na bitku. |
| `tutorial.d2.stuckPlay` | Press Space or 1× to start the fight. | Stlač medzerník alebo 1× a bitka sa začne. |
| `tutorial.d2.stuckPlay.touch` | Tap 1× to start the fight. | Ťukni na 1× a bitka sa začne. |
| `tutorial.d2.early` | Wait for the clash: alarm scent fades within seconds. | Počkaj na zrážku: poplachový pach vyprchá za pár sekúnd. |
| `tutorial.d2.stuck` | The fight is where ants grapple in a knot. Alarm is next to Food trail under Pheromone. | Bitka je tam, kde sa mravce zrážajú v klbku. Poplach je vedľa Potravnej stopy pri feromónoch. |
| `tutorial.d2.done` | A fighting ant releases alarm scent, and nestmates nearby run to it. You just called more of them. | Bojujúci mravec vypúšťa poplachový pach a blízke družky k nemu bežia. Práve si ich privolal viac. TODO(sk-review) |
| `tutorial.d3.title` | Hold on | Vydrž |
| `tutorial.d3.goal` | Keep the alarm on the fight until one side breaks. Speed up if you like. | Drž poplach na bitke, kým jedna strana nepovolí. Ak chceš, zrýchli. |
| `tutorial.d3.stuck` | Alarm fades fast. Paint it again where the knot is thickest. | Poplach rýchlo vyprchá. Nakresli ho znova tam, kde je klbko najhustejšie. |

### 4.4 End screen and restart offer

| Key | en | sk |
| --- | --- | --- |
| `tutorial.end.title` | Tutorial complete | Tutoriál dokončený |
| `tutorial.end.titleMeadow` | First chapter complete | Prvá kapitola dokončená |
| `tutorial.end.win` | Your ants won the duel. Numbers and alarm did it. | Tvoje mravce vyhrali súboj. Rozhodli počty a poplach. |
| `tutorial.end.loss` | Colony B won this time. In the open, numbers decide: bring more of your ants to the fight, and sooner. | Tentoraz vyhrala kolónia B. Na otvorenom rozhodujú počty: priveď do bitky viac mravcov, a skôr. |
| `tutorial.end.draw` | Neither side broke. When the numbers are even, nobody wins on points. | Žiadna strana nepovolila. Keď sú počty vyrovnané, nikto nevyhrá na body. |
| `tutorial.end.timeout` | The fight goes on without you. Ant wars can last for hours. | Bitka pokračuje bez teba. Mravčie vojny môžu trvať celé hodiny. |
| `tutorial.end.meadow` | You can play the duel later from the World menu. | Súboj si môžeš zahrať neskôr z ponuky Svet. |
| `tutorial.end.skipped` | You reached the end. The duel is always there to try again. | Došiel si na koniec. Súboj si môžeš kedykoľvek zahrať znova. |
| `tutorial.end.learnedTitle` | What you learned | Čo si sa naučil |
| `tutorial.end.learned.trail` | A scent trail moves a whole colony. | Pachová stopa pohne celou kolóniou. |
| `tutorial.end.learned.noEntry` | No entry turns ants back, until it fades. | Zákaz vstupu otáča mravce späť, kým nevyprchá. |
| `tutorial.end.learned.alarm` | Alarm brings help to a fight, and numbers win it. | Poplach privolá pomoc do bitky a vyhrávajú počty. |
| `tutorial.end.hintsNote` | Tips will turn up now and then. You can switch them off in the Tools panel. | Občas sa objaví tip. Vypnúť ich môžeš v paneli Nástroje. |
| `tutorial.end.war` | Start a war | Začať vojnu |
| `tutorial.end.trailToy` | Play the trail toy | Hrať stopy |
| `tutorial.end.retryDuel` | Try the duel again | Skúsiť súboj znova |
| `tutorial.end.keepWatching` | Keep watching | Ďalej pozorovať |
| `tutorial.end.later` | Play the duel later | Súboj neskôr |
| `tutorial.end.close` | Close | Zavrieť |
| `tutorial.stale.title` | The ants are already out | Mravce sú už vonku |
| `tutorial.stale.body` | A painted trail works best while the ants are still in the nest. Restart the meadow and paint before you start time? | Nakreslená stopa najlepšie zaberie, kým sú mravce ešte v mravenisku. Začať lúku znova a nakresliť stopu pred spustením času? |
| `tutorial.stale.restart` | Restart the meadow | Začať lúku znova |
| `tutorial.stale.carryOn` | Carry on | Pokračovať |

Slovak note: the Slovak uses masculine past forms for the player ("položil si", "naučil si"),
as the existing catalog does not yet address gender. TODO(sk-review): decide whether to use
neutral wording ("Hotovo: ...") instead.

### 4.5 Hints

| Key | en | sk |
| --- | --- | --- |
| `hint.label` | Tip | Tip |
| `hint.dismiss` | Got it | Rozumiem |
| `hint.done` | Done! | Hotovo! |
| `hint.turnOff` | Turn off tips | Vypnúť tipy |
| `hint.settings.toggle` | Show tips | Zobrazovať tipy |
| `hint.settings.reset` | Show all tips again | Zobraziť znova všetky tipy |
| `hint.pin.offscreen` | {label}: off screen, tap to go there | {label}: mimo obrazovky, ťukni a presuň sa tam |
| `hint.tutorialOffer` | New here? The tutorial takes about 7 minutes: World menu, Play the tutorial. | Si tu nový? Tutoriál trvá asi 7 minút: ponuka Svet, Zahrať tutoriál. TODO(sk-review) |
| `hint.zoomIn` | Scroll over the nest to zoom in on the ants. | Kolieskom nad mraveniskom si priblížiš mravce. |
| `hint.zoomIn.touch` | Pinch over the nest to zoom in on the ants. | Roztiahni dva prsty nad mraveniskom a priblížiš si mravce. |
| `hint.brushFirst` | Press B and paint a food trail from the nest to food. The ants will take it. | Stlač B a nakresli potravnú stopu z mraveniska k potrave. Mravce ju prijmú. |
| `hint.trailFromNest` | Start trails at the nest: ants waiting inside pick up the scent at the entrance. | Stopy začínaj pri mravenisku: mravce čakajúce vnútri zachytia pach pri vchode. |
| `hint.paintEarly` | Paint now, before you start time: a trail works best while the ants are still at home. | Kresli teraz, ešte pred spustením času: stopa najlepšie zaberie, kým sú mravce doma. |
| `hint.speedUp` | Ants are patient; you need not be. 3× and 10× are at the bottom. | Mravce sú trpezlivé, ty nemusíš. 3× a 10× nájdeš dole. |
| `hint.overlays` | Keys 1 to 3 show what the ants smell: food trail, home and no entry. | Klávesy 1 až 3 ukážu, čo mravce cítia: potravnú stopu, domov a zákaz vstupu. |
| `hint.inspect` | Press I and click an ant to see what she is doing and carrying. | Stlač I a klikni na mravca: uvidíš, čo robí a čo nesie. |
| `hint.inspect.touch` | Tap Inspect, then an ant, to see what she is doing and carrying. | Ťukni na Skúmať a potom na mravca: uvidíš, čo robí a čo nesie. |
| `hint.noEntryNest` | No entry this close to the nest keeps your own ants from getting home. | Zákaz vstupu takto blízko mraveniska nepustí tvoje mravce domov. |
| `hint.pileEmpty` | This pile is empty. Ants mark a spent source themselves; lead them on to the next one. | Táto kôpka je prázdna. Vyčerpaný zdroj si mravce označia samy; doveď ich k ďalšiemu. |
| `hint.saveFirst` | The game autosaves every 5 minutes of play. F5 quicksaves whenever you like. | Hra sa sama ukladá každých 5 minút hrania. F5 rýchlo uloží, kedykoľvek chceš. |
| `hint.quickload` | Saved. F9 loads your quicksave back. | Uložené. F9 načíta tvoje rýchle uloženie. |
| `hint.lang` | Formicarium also speaks Slovak: choose SK under Language in the Tools panel. | Formicarium hovorí aj po anglicky: vyber EN v časti Jazyk v paneli Nástroje. |
| `hint.warFirst` | You lead colony A. The war panel counts the living, the fighting and the dead on both sides. | Vedieš kolóniu A. Panel vojny počíta živých, bojujúcich aj mŕtvych na oboch stranách. |
| `hint.warAlarm` | Your ants are fighting. Paint Alarm over the fight to call nestmates to it. | Tvoje mravce bojujú. Nakresli na bitku Poplach a privolaj k nej družky. |
| `hint.warLosing` | Only {n} ant left against {enemy}. Pull back: paint No entry over the fight and hold near your nest, where your ants fight harder.\|Only {n} ants left against {enemy}. Pull back: paint No entry over the fight and hold near your nest, where your ants fight harder. | Zostal ti len {n} mravec proti {enemy}. Ustúp: nakresli na bitku Zákaz vstupu a drž sa pri mravenisku, kde tvoje mravce bojujú tvrdšie.\|Zostali ti len {n} mravce proti {enemy}. Ustúp: nakresli na bitku Zákaz vstupu a drž sa pri mravenisku, kde tvoje mravce bojujú tvrdšie.\|Zostalo ti len {n} mravcov proti {enemy}. Ustúp: nakresli na bitku Zákaz vstupu a drž sa pri mravenisku, kde tvoje mravce bojujú tvrdšie. |
| `hint.warRaid` | Raiders at your nest! Paint Alarm at the entrance to bring out the defenders. | Nájazdníci pri tvojom mravenisku! Nakresli Poplach pri vchode a privolaj obrancov. |
| `hint.warBreached` | Your entrance is broken. Everything you have must go to the nest now. | Tvoj vchod je prelomený. Všetko, čo máš, musí teraz k mravenisku. TODO(sk-review) |
| `hint.warObserver` | You are watching. The A/B switch shows each colony's alarm and territory in turn. | Pozoruješ. Prepínač A/B ukáže poplach a územie najprv jednej, potom druhej kolónie. |

`{enemy}` in `hint.warLosing` is a number formatted with `formatNumber()`. It sits after
"against" / "proti" and needs no plural form in either language ("proti 12", "proti 1"). Note
for review: "where your ants fight harder" rests on the home-ground factor of ADR-011 (Home
field as a territory proxy, `knaden2004` in `war-numbers.md`); keep the wording if WAR-B changes
the factor but not its sign.

---

## 5. Acceptance tests (e2e, Playwright)

All tutorial specs override the default `storageState` (it pre-dismisses the intro). Specs with the
real sim run the meadow at 10× after M6 starts to stay short; the duel uses the real
`tutorial-duel` scenario at seed 1. Where a deterministic war is needed, a `stub:war-tutorial`
variant of the scripted war stub (player colony A, a clash at a fixed tick, a fixed end) is
allowed; that is a dev and e2e build fixture only.

| # | Case | Steps | Expect |
| --- | --- | --- | --- |
| E1 | Start from the intro card | fresh storage → load `/` → click `tutorial.intro.play` | URL has `scenario=tutorial-meadow&tutorial=meadow`; the tracker shows "Step 1 of 13"; the HUD shows Paused; the input log (Export log) starts with one `pause` intent |
| E2 | Complete chapter 1 | M1 Next; M2 wheel and drag; M3 brush stroke from (120, 150) to (230, 90) cm via canvas coordinates; M4 Space; M5 press 1 twice; M6 press 3, then 10, and wait for berry −10 (word 9); M7 press I and click an ant (the inspect pick helper); M8 a no-entry stroke from (168, 107) to (182, 133); M9 open Saves | each step shows its done text; M10 shows both buttons; `formicarium.tutorial.v1` has `step: 'm10'` and every step `done`; no autosave was written (the slots store is unchanged) |
| E3 | Complete chapter 2 | from E2 click On to the duel; D1 Next; D2 Space, wait for A `FIGHTING` > 0, choose Alarm, paint over (100, 60); D3 press 10× until the war ends (≤ 240 sim s) | the war banner shows one Continue button; the end screen shows the title and a win, loss, draw or timeout body; status `done` |
| E4 | Skip | start; press Skip on every step | the end screen shows `tutorial.end.skipped`; no step blocked; M4 skip leaves the sim running at 1× |
| E5 | Leave | start; at M3 press Leave, confirm | the tracker closes; the world keeps running; the World menu reads Continue the tutorial; reload → no tracker |
| E6 | Stuck hint | M3: wait 15 s with the pan tool | `tutorial.m3.stuckTool` shows with a coach mark on the Brush button; a stroke that misses the nest shows `tutorial.m3.missNest` |
| E7 | No entry near the nest | M8: paint no entry with its centre line 15 cm from the entrance | `tutorial.m8.nearNest` shows as a world pin; the step does not complete |
| E8 | Stale meadow | M3 skipped, M4 Space, wait 150 sim s at 10× | the restart offer shows; Restart reloads with `step=m3`, paused |
| E9 | Saves in the tutorial | in M6 press F5 | the quicksave works (toast); loading it with F9 leaves tutorial mode (no tracker, status `suspended`) |
| E10 | Back | M5 → Back | the M4 card shows again without pausing the world; Next returns to M5 |
| E11 | Hints: first trigger | `trail-toy`, intro dismissed, tutorial status `done`, hints storage empty; play 60 s at 1× without painting | `hint.brushFirst` bubble anchored to the Brush button; Got it → never again after reload |
| E12 | Hints: learned | as E11, but paint a food stroke at 30 s | no `brushFirst` ever; `retired` holds it |
| E13 | Hints: cooldown and budget | trigger three priority-3 hints in a row (with a test hook that shortens the play timers, as `?autosaveMs` does) | the second shows only after the cooldown; at most 4 per load |
| E14 | Hints: warning overrides | a priority-3 hint visible; paint no entry near the nest | `hint.noEntryNest` replaces it at once |
| E15 | Hints off | Tools → uncheck Show tips; reload; meet any trigger | no bubble; `formicarium.hints.v1.enabled` is false |
| E16 | Hints in a war | `war-symmetric`, wait for A `FIGHTING` > 0 for 10 sim s at 10× | `hint.warAlarm` anchored to the Alarm button; `war-symmetric-watch` instead shows `hint.warObserver` and never `warAlarm` |
| E17 | No hints during the tutorial | run E2 with every hint trigger met | no hint bubble while the tracker is open |
| E18 | Slovak | `formicarium.locale.v1` = `sk`; run E1 and the first three steps; then E11 | every tracker, card and bubble text equals the `sk.ts` entry; no English words; the plural in `tutorial.progress.loads` reads "2 náklady" and "5 nákladov" |
| E19 | Mobile portrait | the device project of UX-M (for example a 390 × 844 touch viewport): E1 to M3 with touch gestures (`page.touchscreen`, pinch via CDP in Chromium) | the `.touch` goal texts show; the tracker and the coach marks stay inside the safe area and clear of the time bar; the Brush coach mark points at the drawer toggle when the Tools drawer is closed |
| E20 | Mobile landscape, short screen | 844 × 390: M5 and the hint bubble | the bubble and the tracker do not overlap each other or the canvas centre (geometry assertions) |
| E21 | Storage blocked | `localStorage` throws: run E1 to M10 and On to the duel | chapter 2 starts from the URL state (`tutorial=duel&step=d1`); hints work for the page load |
| E22 | Golden unchanged | the existing golden specs | pass unchanged (no new hash) |
| E23 | Replay of a tutorial run | finish M6, Export log, `pnpm fm replay` on the file | exit 0; the scenario in the header is `tutorial-meadow` |

Unit tests (vitest, frontend lane): every step's `success` and `stuck` over hand-made facts; the
`touches` geometry (including the separate-strokes case of M3 and the 20 cm footprint rule of M8); the hint
engine (priority, cooldown, budget, dismissed, learned, quiet moments, tips off, storage that
throws); the URL parse (`tutorial` only with the matching scenario; `worldSearch` drops it); the
catalog test already enforces the en/sk key and placeholder parity.

---

## 6. Open questions

| # | Question | Owner | Default if unanswered |
| --- | --- | --- | --- |
| Q1 | The painted-trail finding (§1.1 point 2) applies to the whole game: a trail painted after the first half minute barely recruits for minutes, because only ants at the entrance pick it up. Should the sim or a balance lane let searching ants outside take up a painted trail more readily? It is a toy-model property (`recruitSenseRadiusCm`, `idleLeaveProb`) and affects how the brush feels in `trail-toy`. | owner, sim lane | The tutorial works around it (start paused, `paintEarly` and `trailFromNest` hints); no sim change from this lane |
| Q2 | Should the duel be 24 against 16 (player favoured), or 20 against 20 with a different lesson? | owner | 24 against 16 |
| Q3 | Show the tutorial offer automatically on the very first visit instead of the intro card? | owner, UX-A | Keep the intro card, with the tutorial as its first button |
| Q4 | Slovak gender for the player (§4.4 note) | sk reviewer | masculine past forms, as today |
| Q5 | Should "Try the duel again" keep 24 against 16, or step to 20 against 20 after a win? | owner | keep 24 against 16, next seed |
