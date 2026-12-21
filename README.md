# Formicarium

Browser ant colony simulation. The simulation runs deterministically in a Web Worker; the main
thread renders (PixiJS 8) and shows the UI (Preact).

Status: milestone M0 (the trail toy) is built and in review; M1 (living colony) is being
designed. See the status table in `docs/implementation-plan.md`.

## Docs

| Doc                           | Contents                                                                                                                                                 |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/spec.md`                | Game spec (exported from the source doc)                                                                                                                 |
| `docs/implementation-plan.md` | Milestones M0–M5, work packages, status, open decisions                                                                                                  |
| `docs/adr/`                   | Architecture decisions: time scales, determinism, entity storage, sim–render bridge (each with dated addenda); data schema and M1 colony model to follow |
| `docs/design/`                | Biological values with sources, balance targets, field-guide texts (from M1)                                                                             |
| `CLAUDE.md`                   | Working rules for agents: binding docs, hard rules, lane workflow, host quirks, deploy                                                                   |

## Requirements

Node 22.12+ (push CI uses the current LTS, 26; see `.nvmrc`), pnpm 12 (pinned by `packageManager`, installed through corepack) with `pnpm install`. Dependency versions: `docs/dependencies.md`.

## Scripts

| Command               | What it does                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`      | `tsc` in every package plus root files                                                                    |
| `pnpm lint`           | ESLint (incl. determinism rules for `packages/sim`) and Prettier check                                    |
| `pnpm format`         | Prettier write                                                                                            |
| `pnpm test`           | Vitest unit tests for all packages and the lint-rule tests                                                |
| `pnpm build`          | Builds the app to `packages/app/dist`                                                                     |
| `pnpm e2e`            | Builds, then Playwright on Chromium against `vite preview`                                                |
| `pnpm e2e:all`        | Same on Chromium, Firefox and WebKit                                                                      |
| `pnpm verify`         | Local full gate (check, 3-browser e2e, golden, emergence, war, disease, living, bench); git note `verify` |
| `pnpm verify:status`  | Prints the verify record for a commit (default HEAD) and whether every step passed                        |
| `pnpm check`          | typecheck + lint + test                                                                                   |
| `pnpm test:emergence` | Headless emergence gate: two food sources, 20 seeds, 8 jobs                                               |
| `pnpm bench`          | Tick benchmark of the 20,000-ant scene (mean, p95, per-phase breakdown)                                   |
| `pnpm fm ...`         | Headless CLI: `run`, `replay <log.flg>` (prints the final hash), `emergence`, `first-delivery`, `bench`   |
| `pnpm golden:update`  | Regenerate the golden log (review the hash change before committing)                                      |

First e2e run: `pnpm exec playwright install --with-deps`. On a host that Playwright does not
list as supported, set `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`.

The app needs cross-origin isolation (`SharedArrayBuffer`): Vite dev and preview send COOP/COEP
headers, and `packages/app/public/_headers` does the same on Cloudflare Pages.

## Run it

```
pnpm install
pnpm --filter @formicarium/app dev        # http://localhost:5173
# or: pnpm build && pnpm --filter @formicarium/app preview
```

The default page runs the real simulation (`packages/sim`) in a worker: the `trail-toy`
scenario with 300 ants, pheromone overlays (food, home, no entry; keys 1 to 3), a brush (key B)
that deposits real pheromone, pause, 1x/3x/10x and "Skip to next event" (keyboard: Space pauses, K skips) in the top bar, and a **⋯ menu** with Saves,
**World** (scenario cards, seed and ants), language, UI scale, help and shortcuts, and the
**Developer panel** (live ants, carriers, food delivered and remaining, field chunks, tick time per
phase and the last checkpoint hash; hidden unless `?debug=1` or switched on in the menu).
**Export log** is in the Saves dialog.

### Languages

English and Slovak (`EN` / `SK` in the ⋯ menu). The first visit follows the browser language (Czech and other languages fall back to English); the choice is saved in `localStorage`. Strings live in `packages/ui/src/i18n/` (`en.ts`, `sk.ts` with the glossary).

### URL parameters

| Parameter               | Meaning                                                                                                                                                                                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scenario=ID`           | `trail-toy` (default), `two-sources`, `bench-20k`, `env-garden`, `env-forest`, `env-steppe`, `env-urban`; `stub:N` is the N-dot stub                                                                                                                      |
| `seed=N`                | Run seed, uint32 (default 1)                                                                                                                                                                                                                              |
| `ants=N`                | Initial ants, 1 to 20,000 (default: the scenario's own count)                                                                                                                                                                                             |
| `view=3d\|2d`           | Start in the 3D or the 2D view (the remembered choice, set in the ⋯ menu or with the view toggle, is the default; 3D if nothing is stored, 2D where WebGL 2 is missing). The tutorial always starts in 2D                                                 |
| `webgl=0`               | Never start the 3D view: the toggle says so and the page stays in 2D (tests and slow machines)                                                                                                                                                            |
| `bridge=copy`           | Force the transferable-copy bridge instead of `SharedArrayBuffer`                                                                                                                                                                                         |
| `dots=N`                | Shorthand for `scenario=stub:N` (bridge and frame-time tests)                                                                                                                                                                                             |
| `replay=/path.flg`      | Replay a same-origin FLG1 log headless in the worker and show the result                                                                                                                                                                                  |
| `load=SLOT`             | Start from a saved run (`auto-1..3`, `quick`, `slot-1..8`); set by the Saves panel                                                                                                                                                                        |
| `predators=1\|0`        | The Predators switch of a run (ADR-015): on by default in the four environments, ignored in every other world. `stub:predators` is the scripted predator stub (dev and e2e builds). The production build shows no switch until the real sim has predators |
| `debug=1`               | Show the developer panel (expanded); the ⋯ menu has the same switch                                                                                                                                                                                       |
| `tutorial=meadow\|duel` | Tutorial chapter (docs/design/tutorial-and-hints.md); valid only with `scenario=tutorial-meadow` or `tutorial-duel`; `step=m3` picks the step. "New world" drops both                                                                                     |

"Start" in the World dialog sets these parameters and reloads the page. Export the log first if you want to keep
the current run: the log lives in the worker's memory.

### Saves

**Saves** in the ⋯ menu opens the saved-games panel (ADR-007): 3 rotating autosaves, 1 quicksave and 8
named slots in IndexedDB (database `formicarium-saves`, stores `slots` and `files`, written in one
transaction). Per slot: save, load, rename, delete, export (a `.fmsave` download) and import (file
picker or drop; the header is checked on the main thread, the worker checks the rest).

- **Keys:** `F5` quicksave, `F9` quickload. The page cancels the browser's F5 reload (a held key,
  Ctrl+F5 and Shift+F5 still reload). Ctrl+S and Ctrl+L stay with the browser.
- **Autosave** every 5 real minutes of unpaused play, and before "New world" replaces a run (the
  confirm dialog is then skipped; it comes back with the log export when nothing could be saved).
  The switch is in the panel and is remembered. No save on `pagehide`.
- **Load** hands the file to a fresh worker, so the page reloads with `?load=<slot>`; the run starts
  paused. A refused file shows the reason (`LoadRefusal`) and a new default world starts.
- **Limits:** 64 MiB stored, 256 MiB uncompressed. Quota full or IndexedDB missing (private mode)
  show a message with a "Save to a file" button; nothing is lost silently.
- Dev and e2e builds only: `?hintScale=N` multiplies the play-time clocks of the tips and the
  tutorial's stuck timers; `?autosaveMs=N` shortens the autosave interval; the stub backend writes
  a fake save (`stub:N` scenarios) so the UI is testable before the real sim save (lane M2-S).

### Tutorial and tips

**Play the tutorial** (intro card, or World menu) loads `tutorial-meadow` paused (chapter 1: ten
steps) and then `tutorial-duel` (chapter 2: three steps). The tracker never blocks the world, and
the tutorial paints nothing for you: it sends one `pause` intent at the start of a chapter, so a
tutorial run is an ordinary run and its log replays with `pnpm fm replay`. Autosave rests while the
tracker is open, loading a save leaves tutorial mode, and the state lives in
`formicarium.tutorial.v1` (the URL carries it when storage is blocked). Tips (19 contextual hints,
priorities, a 90 s cooldown, 4 per page load) are in `formicarium.hints.v1`; **Show tips** in the
Tools panel switches them off. Code: `packages/ui/src/tutorial/`, `packages/ui/src/hints/`, wiring
in `packages/app/src/tutorial-glue.ts`.

### Input logs

A run is its seed, scenario, ant count, capacity and the intents (brush, speed, pause, focus),
stamped with the tick they apply on. **Export log** downloads them as an FLG1 version 4 file
(ADR-004 section 8; the header carries capacity, ant count and scenario, so the file alone
rebuilds the run), with a checkpoint hash every 100 ticks and the final hash at the end:

```
pnpm fm replay formicarium-trail-toy-seed1-t1234.flg    # exit 0: all checkpoints and the end hash match; prints the final hash
pnpm fm run --scenario two-sources --seed 3 --ticks 3000 --log run.flg
pnpm fm first-delivery trail-toy --seeds 20   # median seconds to the first and 100th delivery at 1x
pnpm fm colony m1-colony --seeds 20 --days 40 --jobs 8 --gate   # nightly-style full run: M1 exit-test bands (ADR-008 k), one child process per seed
pnpm fm colony m1-colony --seeds 4 --days 12 --jobs 4 --gate    # the short gate CI runs (B1 only)
pnpm fm colony m1-sugar-cut --seeds 20 --days 40 --jobs 8       # also m1-protein-cut, m1-queen-removed: S, P and Q bands
```

A log must end with exactly one end record, carry the checkpoint every 100 ticks up to its end
tick, and hold nothing after it; a log cut short or padded is refused (exit 2), not replayed as
ok. Header and intent values are range-checked before anything runs (end tick at most
10,000,000, capacity at most 262,144, brush points inside the world plus one brush radius).

## CI

Push CI (`ci.yml`, Node 26) runs typecheck, lint, vitest and build only, and skips docs-only pushes.
Every other gate below runs in the manually dispatched `Full` workflow (`full.yml`) or locally with
`pnpm verify`, which records the result for the commit in a local git note (`pnpm verify:status`).

## Gates and what they prove

| Gate                    | Command                                                                | Proves                                                                                                                                                                                                                                                                                |
| ----------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit and lint           | `pnpm check`                                                           | Types, determinism lint rules for `sim`, the import boundary (only the worker path loads `sim` and `data`), all unit tests                                                                                                                                                            |
| Emergence               | `pnpm test:emergence`                                                  | Two food sources, 20 seeds, per layout also run without trail laying: for distance ratios 1.5 and up, over 80 % of the pickups come from the nearer pile and the lift over the no-trail control is at least 20 points. See "What emergence shows" below                               |
| Golden replay, Node     | `pnpm fm replay packages/tools/fixtures/golden/trail-toy.flg`          | The committed log (brush, 10x, pause, focus intents) reproduces every checkpoint and the final hash `cfcf824cd9eee1f0` (entity layout 3; `18cf6edf3f9d4ff2` under layout 1); the sidecar `.flg.json` is the source of truth                                                           |
| Golden replay, browsers | `pnpm e2e:all` (`e2e/golden.spec.ts`, tag `@golden`)                   | Chromium, Firefox and WebKit produce the same final hash as Node: the sim is deterministic across engines                                                                                                                                                                             |
| Real sim in the browser | `pnpm e2e` (`e2e/real.spec.ts`, `bridge.spec.ts`)                      | Ants move, food is delivered, the brush changes fields and overlays, the exported log replays in Node, in both bridge modes                                                                                                                                                           |
| Living colony           | `pnpm fm colony m1-colony --seeds 4 --days 12 --jobs 4 --gate`         | CI: 100 workers are reached in 5.5-12 game days on 4 seeds. The nightly-style run (20 seeds, 40 days, `--seeds 20 --days 40 --jobs 8 --gate`, about 30 min on 8 cores) judges every band of ADR-008 k; the balance numbers and what is not met are in `docs/design/m1-balance-log.md` |
| Benchmark               | `pnpm bench`                                                           | Mean and p95 tick time at 5,000 and 20,000 ants; the plan's decision threshold is 10 ms mean (CI fails over 25 ms: `fm bench bench-20k --gate --max-ms 25`)                                                                                                                           |
| Browser performance     | `pnpm exec playwright test -c e2e/playwright.config.ts --project=perf` | Worker tick time and render CPU time per frame at far, mid and close zoom with 5,000 and 20,000 real ants (software GL hosts: fps is not meaningful, CPU time is); the 20k save/load budget runs alone with `--project=perf-save --no-deps`                                           |

### What emergence shows

`pnpm test:emergence` runs five layouts of two equal piles around one nest (20 seeds each, 3,000
ticks of warm-up and 3,000 measured) and repeats each with trail laying switched off. Measured
(pooled share of pickups from pile 0 / the nearer pile):

| Layout                | Far/near | With trails | No-trail control | Lift      | Seeds over 80 %            | Role          |
| --------------------- | -------- | ----------- | ---------------- | --------- | -------------------------- | ------------- |
| `two-sources`         | 2.0      | 97 %        | 59 %             | 38 points | 20/20                      | gate          |
| `two-sources-ratio15` | 1.5      | 96 %        | 54 %             | 41 points | 20/20                      | gate          |
| `two-sources-ratio3`  | 3.0      | 95 %        | 63 %             | 31 points | 20/20                      | gate          |
| `two-sources-ratio12` | 1.2      | 88 %        | 51 %             | 37 points | 16/20                      | reported only |
| `two-sources-equal`   | 1.0      | 50 %        | 52 %             | none      | 10/20 pile 0, 18/20 locked | control       |

What this supports, and what it does not:

- The colony concentrates its traffic on the nearer of two equal piles when the far pile is at
  least 1.5 times as far. Part of that is geometry: with no trails at all, 54-63 % of the traffic
  already goes to the nearer pile. The trail adds 31-41 points on top, and the gate requires at
  least 20.
- It is not a shortcut finder. When both piles are equally far, about 90 % of the seeds lock onto
  one of them, chosen by whichever the first successful forager happened to find; the pooled
  share is 50 % only because the seeds split evenly between the two piles. The first discovery
  matters as much as the distance, so a colony can stay on a longer route it found first.
- At ratio 1.2 the nearer pile wins 88 % pooled, but only 16 of 20 seeds pass 80 %, so that case
  is reported, not gated.

The golden log is regenerated with `pnpm golden:update` only when sim behaviour or data changes
on purpose; the final hash in `trail-toy.flg.json` then changes and the change is reviewed. A
log-format-only change must not change the hash.

## Layout

`packages/` sim, data, protocol, render, ui, app, tools (server is a placeholder); `e2e/`
Playwright; `config/` lint-rule tests. `sim` may import only `data` and `protocol`.
