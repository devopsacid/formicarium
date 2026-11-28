# Formicarium

Browser ant colony simulation. The simulation runs deterministically in a Web Worker; the main
thread renders (PixiJS 8) and shows the UI (Preact). See `docs/spec.md` and
`docs/implementation-plan.md`.

## Requirements

Node 22+, pnpm 12 (`pnpm install`).

## Scripts

| Command          | What it does                                                               |
| ---------------- | -------------------------------------------------------------------------- |
| `pnpm typecheck` | `tsc` in every package plus root files                                     |
| `pnpm lint`      | ESLint (incl. determinism rules for `packages/sim`) and Prettier check     |
| `pnpm format`    | Prettier write                                                             |
| `pnpm test`      | Vitest unit tests for all packages and the lint-rule tests                 |
| `pnpm build`     | Builds the app to `packages/app/dist`                                      |
| `pnpm e2e`       | Builds, then Playwright (Chromium, Firefox, WebKit) against `vite preview` |
| `pnpm check`     | typecheck + lint + test                                                    |

| `pnpm test:emergence` | Headless emergence gate: two food sources, 20 seeds, 8 jobs |
| `pnpm bench` | Tick benchmark of the 20,000-ant scene (mean, p95, per-phase breakdown) |
| `pnpm fm ...` | Headless CLI: `run`, `replay <log.flg>`, `emergence`, `bench` |
| `pnpm golden:update` | Regenerate the golden log (review the hash change before committing) |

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
that deposits real pheromone, pause and 1x/3x/10x (keyboard: Space pauses), a debug panel with
live ants, carriers, food delivered and remaining, field chunks, tick time per phase and the last
checkpoint hash, **Export log** and **New world**.

### URL parameters

| Parameter          | Meaning                                                                       |
| ------------------ | ----------------------------------------------------------------------------- |
| `scenario=ID`      | `trail-toy` (default), `two-sources`, `bench-20k`; `stub:N` is the N-dot stub |
| `seed=N`           | Run seed, uint32 (default 1)                                                  |
| `ants=N`           | Initial ants, 1 to 20,000 (default: the scenario's own count)                 |
| `bridge=copy`      | Force the transferable-copy bridge instead of `SharedArrayBuffer`             |
| `dots=N`           | Shorthand for `scenario=stub:N` (bridge and frame-time tests)                 |
| `replay=/path.flg` | Replay a same-origin FLG1 log headless in the worker and show the result      |

"New world" sets these parameters and reloads the page. Export the log first if you want to keep
the current run: the log lives in the worker's memory.

### Input logs

A run is its seed, scenario, ant count, capacity and the intents (brush, speed, pause, focus),
stamped with the tick they apply on. **Export log** downloads them as an FLG1 version 2 file
(ADR-004 section 8; the header carries capacity, ant count and scenario, so the file alone
rebuilds the run), with a checkpoint hash every 100 ticks and the final hash at the end:

```
pnpm fm replay formicarium-trail-toy-seed1-t1234.flg    # exit 0: all checkpoints match
pnpm fm run --scenario two-sources --seed 3 --ticks 3000 --log run.flg
```

## Gates and what they prove

| Gate                    | Command                                                                | Proves                                                                                                                                                            |
| ----------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit and lint           | `pnpm check`                                                           | Types, determinism lint rules for `sim`, the import boundary (only the worker path loads `sim` and `data`), all unit tests                                        |
| Emergence               | `pnpm test:emergence`                                                  | Two food sources at unequal distance, 20 seeds: over 80 % of the traffic ends on the shorter path (the colony finds shortcuts without anyone planning them)       |
| Golden replay, Node     | `pnpm fm replay packages/tools/fixtures/golden/trail-toy.flg`          | The committed log (brush, 10x, pause, focus intents) reproduces every checkpoint and the final hash `287229139010f20f`                                            |
| Golden replay, browsers | `pnpm e2e` (`e2e/golden.spec.ts`, tag `@golden`)                       | Chromium, Firefox and WebKit produce the same final hash as Node: the sim is deterministic across engines                                                         |
| Real sim in the browser | `pnpm e2e` (`e2e/real.spec.ts`, `bridge.spec.ts`)                      | Ants move, food is delivered, the brush changes fields and overlays, the exported log replays in Node, in both bridge modes                                       |
| Benchmark               | `pnpm bench`                                                           | Mean and p95 tick time at 5,000 and 20,000 ants; the plan's decision threshold is 10 ms mean (CI fails over 25 ms: `fm bench bench-20k --gate --max-ms 25`)       |
| Browser performance     | `pnpm exec playwright test -c e2e/playwright.config.ts --project=perf` | Worker tick time and render CPU time per frame at far, mid and close zoom with 5,000 and 20,000 real ants (software GL hosts: fps is not meaningful, CPU time is) |

The golden log is regenerated with `pnpm golden:update` only when sim behaviour or data changes
on purpose; the final hash in `trail-toy.flg.json` then changes and the change is reviewed. A
log-format-only change must not change the hash.

## Layout

`packages/` sim, data, protocol, render, ui, app, tools (server is a placeholder); `e2e/`
Playwright; `config/` lint-rule tests. `sim` may import only `data` and `protocol`.
