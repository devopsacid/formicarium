# Formicarium — notes for Claude

Browser ant-colony simulation game. A deterministic simulation runs in a Web Worker, the main
thread renders it with PixiJS 8, and the UI is Preact. It is a static site with no backend
(Cloudflare Pages). The game spec is `docs/spec.md`. The source of truth for that spec is the Claude doc
https://claude.ai/artifact/BVPz7RnxUQM9Mhzeviqcuc, exported to `docs/spec.md` because subagents
cannot read the doc. Build order and status are in `docs/implementation-plan.md`.

## Read before changing code

| Doc                                             | Binding for                                                                                                                                                                                                                                                                |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/adr/001-time-scales.md`                   | Sim clock (1 sim s = 1 real s at 1×, 100 ms tick, 7,200 ticks per game day, 28-day year), life-history ×28/365, every energy flow ×120, unit suffixes                                                                                                                      |
| `docs/adr/002-determinism.md`                   | Integer and fixed-point formats, allowed `Math`, `Math.fround` discipline, lookup tables, murmur3 RNG, state hash                                                                                                                                                          |
| `docs/adr/003-entity-storage.md`                | Column store layout, ids with generation, deferred spawn/free, scheduler, reduced-detail stepping at 10×                                                                                                                                                                   |
| `docs/adr/004-sim-render-bridge.md`             | Worker messages, snapshot slots with the PAIR/HELD protocol, copy fallback, field chunks, intents, FLG1 input log                                                                                                                                                          |
| `docs/adr/005-data-schema-and-units.md`         | Data schema, validators and unit suffixes                                                                                                                                                                                                                                  |
| `docs/adr/006-layers-underground-navigation.md` | Surface/underground layers, nest grid, navigation (M2)                                                                                                                                                                                                                     |
| `docs/adr/007-save-format.md`                   | Save format and versioning                                                                                                                                                                                                                                                 |
| `docs/adr/008-m1-colony-model.md`               | M1 living colony: tasks, brood, queen, trophallaxis, exit gate (passed 2026-12-02, see addendum)                                                                                                                                                                           |
| `docs/adr/009-species-and-biomes.md`            | Playable species, biomes, New Game flow                                                                                                                                                                                                                                    |
| `docs/adr/011-two-colony-war-slice.md`          | Two-colony war slice (early M4): combat, alarm, raids, AI                                                                                                                                                                                                                  |
| `docs/adr/012-terrain-environments-3d-view.md`  | Terrain height map, biome files (garden, forest floor, steppe, urban), optional three.js 3D view (accepted, after M2)                                                                                                                                                      |
| `docs/adr/013-wasm-hot-path.md`                 | WASM rejected by owner 2026-12-13 (JS only); still binding: the X1 measurement protocol (decision 10), the §2 profile, the JS lead plan and the rule that nest features are never cut for speed (addendum 2026-12-13)                                                      |
| `docs/adr/014-nest-detail-data.md`              | Nest detail data: per-ant task from the visual byte, room departments from tags, the `occupancy` message (protocol 7), the client task history; no sim change                                                                                                              |
| `docs/adr/015-predators.md`                     | Predators slice 1: per-run world flag (init, FLG1 v6 byte 41, save @62), animal store (storeId 1, ANIMALS section 14), hunters and bird event, alarm avoid and flee, placePredator intent, snapshot layout 6 animal block, protocol 9; older saves load with predators off |
| `docs/design/`                                  | Biological numbers with sources (game-designer)                                                                                                                                                                                                                            |

Each ADR ends with dated addenda that record how the code deviates from the original text.
Read the addenda as well as the main body.

## Toolchain

- Node: push CI runs the current LTS (26, see `.nvmrc`); the dispatched Full run also runs the oldest allowed line (22) with `FM_LEAN=1` (slow test files skipped); `engines` is `>=22.12`. pnpm is pinned by `packageManager` (corepack fetches it).
- TypeScript is held at 6.0.x until typescript-eslint supports 7. Versions, latest releases and reasons are in `docs/dependencies.md`.

## Commands

```
pnpm install
pnpm check                 # typecheck + eslint/prettier + vitest (~2 min)
pnpm build                 # packages/app/dist
pnpm e2e                   # build + Playwright on Chromium only (the local default)
pnpm e2e:all               # build + Playwright on chromium, firefox, webkit (and perf)
pnpm verify                # local full gate: check, e2e on 3 browsers, golden, emergence, war, disease, living, bench; writes a git note
pnpm verify:status [sha]   # prints the verify record and whether every step passed for that commit
pnpm test:emergence        # 20-seed emergence gate with no-trail controls
pnpm bench                 # 5k/20k-ant tick benchmark (only meaningful on an idle machine)
pnpm fm <run|replay|emergence|first-delivery|bench> ...   # headless CLI via tsx
pnpm golden:update         # regenerate the golden log; only for intended sim/data changes
pnpm --filter @formicarium/app dev                         # http://localhost:5173
```

The README has the URL parameters, the input-log format and what each gate proves.

## Hard rules

- **Determinism.** `packages/sim` and the pure part of `packages/protocol` are linted against an
  allow-list:
  - `Math` only as abs, sign, min, max, floor, ceil, round, trunc, fround, imul, clz32 and sqrt;
  - no `Date`, `performance`, DOM, `**`, `for…in`, bare `sort`, or `toString(radix)` on non-integers;
  - sim imports only `@formicarium/data` and `@formicarium/protocol`.
    Do not weaken a rule to make code pass. Use the lookup tables and fixed-point helpers.
- **No allocation in the tick path.** An allocation-probe test enforces this.
- **Tunables live in `packages/data`** (`tuning.json`, `scenarios.json`), with validators and unit suffixes. Do not scatter constants in code.
- **Golden replay.** `packages/tools/fixtures/golden/trail-toy.flg` and its sidecar `.flg.json`
  pin the final hash. A change to sim behaviour or data changes the hash, and that change must
  be deliberate, made with `pnpm golden:update` and reported. A refactor or a log-format change
  must keep the hash. The browser golden e2e must read the expected hash from the sidecar.
- **Bibliography.** `packages/data/src/bibliography.json` is generated from `docs/design/bibliography.md`, and CI fails when they differ. Any lane that edits the `.md` runs `pnpm gen:data` and commits the regenerated JSON in the same commit.
- **The main thread never imports `sim` or `data`.** Only the worker path does, and a lint rule enforces this.
- **Protocol changes** bump `PROTOCOL_VERSION` / `SNAPSHOT_LAYOUT_VERSION` / `INPUT_LOG_VERSION` as ADR-004 says, and get an ADR addendum.
- **UI text goes through i18n.** Every new user-visible string is a message key in `packages/ui/src/i18n/en.ts` with a matching entry in `sk.ts`, written with the glossary at the top of `sk.ts` (a unit test fails when the key sets or placeholders differ). No hard-coded text, no concatenated translated fragments (use `{placeholders}`, `plural()` for counts and `formatNumber()` for numbers). Canvas text goes through `Renderer.setLabels`.
- **Headers.** `packages/app/public/_headers` holds COOP/COEP (needed for
  `SharedArrayBuffer`), the CSP and the other security headers. The dev and preview servers must
  send the same headers, on 304 responses too, because WebKit refuses the worker otherwise.

## How work is organised

- Work is split into **lanes** that run as subagents in parallel. Each lane has its own git
  worktree under `/home/claude/formicarium-wt/<lane>` on a branch `lane/<name>`, and explicit
  package ownership so lanes do not conflict.
  - Sim lanes own `sim`, `tools`, `data`, `eslint.config.js` and `config/`.
  - Client lanes own `app`, `render`, `ui`, `protocol` and `e2e`.
  - Architecture lanes own `docs/adr`.
  - Content lanes own `docs/design` and, later, the data content.
- Write tests first. Finish every lane by:
  1. rebasing onto main and running `pnpm check` (plus `pnpm e2e`, Chromium, when client code or the golden hash changed);
  2. `git merge --ff-only` into main;
  3. `git push origin main` (the owner wants every feature pushed);
  4. `git worktree remove` and `git branch -d` (never `-D`, never force-push).
- Review with the `tester` (sim probes, mutants), `code-reviewer` and `tester-ui` (real browsers)
  agents before a deploy.
- Commit trailers use the attribution lines the session gives you
  (`Co-Authored-By: Claude … <noreply@anthropic.com>` plus a `Claude-Session:` line).
- Temporary files go in `~/.tmp/formicarium-<lane>/` and are deleted afterwards, never `/tmp`.
  Shared screenshots go in `/home/claude/share/formicarium-m0/`.
- Leave the untracked `.codegraph/` index alone. `codegraph explore "<symbols>"` answers code questions quickly.

## Environment quirks (this host)

- **e2e port.** Locally `pnpm e2e` serves its preview on a port derived from the worktree path (20000-29999; CI uses 4173), never reuses a running server and fails fast if the port is busy. `E2E_PORT=<n>` overrides it.
- **WebKit** needs `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`. Two system libraries are
  copied into the Playwright cache because there is no sudo here.
  `sudo pnpm exec playwright install-deps webkit` would fix it properly.
- **Playwright browsers are shared with other projects.** `~/.cache/ms-playwright` is one cache for
  the whole host, and a `playwright install` in another project can delete the builds this repo
  needs (it happened on 2026-12-21: Firefox and WebKit were gone, so every test in those browsers
  failed with "Executable doesn't exist"). Repair: `pnpm exec playwright install firefox webkit`
  here, then copy the WebKit libraries again into `webkit-<build>/minibrowser-{wpe,gtk}/sys/lib/`
  (`libavif.so.16`, `libgav1.so.1` and `libabsl_*.so.20220623` from the `kf6-core24` snap,
  `libmanette-0.2.so.0` from the `gnome-42-2204` snap). Check that all three browsers launch
  before a long `pnpm verify`.
- **Firefox** on this host has no WebGL. Ant and overlay drawing can only be judged in Chromium
  and WebKit here, but the dispatched Full run on GitHub runs all three browsers (and `pnpm verify` runs them here, with Firefox 3D tests skipped).
- **Rendering and benchmarks.** Rendering is software GL, so fps is meaningless here; judge render
  CPU ms per frame instead. Tick benchmarks vary by 3–10× when other agents are running browser
  tests, so quote the load average with any number.
- **Pushing.** `git push` goes over SSH: the push URL is set to `git@github.com:devopsacid/formicarium.git`.
  The `gh` token lacks the `workflow` scope, so pushing over HTTPS fails on `.github/workflows/`.
  The GitHub repo is **public**.
- **CI** is lean because the owner's GitHub Actions credit is limited.
  - On push to main and on pull requests, `.github/workflows/ci.yml` runs only typecheck, lint,
    vitest and build on Node 26 (about 9 runner-minutes). Pushes that change only `docs/adr/**`,
    `docs/*.md`, `README.md` or `CLAUDE.md` skip it (not `docs/design/**`: CI checks the
    bibliography JSON against it), so run `pnpm check` locally for those, as prettier covers them there.
    A newer push to the same ref cancels the older run.
  - `.github/workflows/full.yml` (workflow `Full`) runs only on `workflow_dispatch`: Node 22 with
    `FM_LEAN=1`, Playwright on three browsers (no subset), golden replays, emergence, disease,
    benchmarks, war and living gates. Dispatch it with `gh workflow run full.yml -R devopsacid/formicarium`
    (the `gh` token has `repo` but not `workflow`; dispatching needs only `repo` for classic tokens,
    but this was not tried, so the owner may have to use the Actions tab). Do not dispatch without the owner's say-so.
  - The gate commands live in `package.json` (`gate:*`) and `tools/`, so `full.yml` and
    `pnpm verify` run the same ones.
  - Check runs with `gh run list -R devopsacid/formicarium`.

## Deploying (Cloudflare Pages)

- Follow the `cf-pages-deploy` skill.
- Only `secrets-manager` reads the token (`pass` entry `cloudflare-token-write`, an account-owned
  `cfat_` token for account `2badee882679b77acf215905e6efcfd2`).
- Build from a clean `git archive` of a commit that has a passing `pnpm verify` record (`pnpm verify:status <sha>` exits 0; the note is local to the machine that ran it) or a green dispatched Full run, and deploy with
  `deployer-cloudflare` using a pinned wrangler.
- The Pages project is `formicarium`, created 2026-11-28. Its subdomain is
  **`formicarium-11i.pages.dev`**, because `formicarium.pages.dev` belongs to someone else.
  - The M0 preview is on branch `m0-preview`: https://m0-preview.formicarium-11i.pages.dev
  - Production (branch `main`): https://formicarium-11i.pages.dev/ — first deployed 2026-11-29 from `cfd1fc0`; redeployed 2026-11-30 from `7e4842b`; redeployed 2026-12-09 from `8d7ce02` and then `f8865cb` (UX overhaul, dark/light themes, tutorial and hints, phone layout, living colony, faster tick, newest stable packages, save-rename fix); redeployed 2026-12-12 from `da6b154` (four environments with terrain and water, 3D view as the default with a 2D setting, forest and steppe balance); redeployed 2026-12-14 from `44783f6` (nest detail view: room chips, work marks, room card and work charts; nest speed fixes); redeployed 2026-12-21 from `0effaf2` (garden world as the default, tilted 3D camera, founding first-run text, tools-heading fix; first deploy gated by `pnpm verify`); redeployed 2026-12-23 from `82e1e58` (activity card on the right under the Colony chip, Skip to next event, desktop, phone and 3D-world design passes; predator code ships with `PREDATORS_REAL_ENABLED` off).
- Use `wrangler@4.40.0`, the version the other Pages projects use. In 4.169 `pages project
create` goes to the Workers-based backend and fails. `pages deploy` with 4.40.0 works.
  `wrangler@4.169.1` (latest on 2026-11-30) still lists `pages deploy` with the same Direct Upload
  options (checked with `--help` only; nothing was deployed). Recommendation: keep 4.40.0 for the
  next approved deploy, and trial 4.169.1 on the `m0-preview` branch first before moving the pin.
  The project exists, so `pages project create` is not needed again.
- Each deploy needs approval. Preview and production are separate approvals, and so are
  domains and DNS.
