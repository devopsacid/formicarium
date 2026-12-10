# Dependencies and toolchain

Audit of 2026-12-09 against the npm registry, nodejs.org and GitHub releases. Stable releases only
(no alpha, beta or RC). Update this table whenever a version moves.

## Runtime and tools

| Name | Before | Latest stable | Action | Notes |
| --- | --- | --- | --- | --- |
| Node (CI) | 26 (`.nvmrc`, floating major) + 22 on the check job | 26.15.0 (LTS "Lithium") | none | `.nvmrc` is the major only, so CI already picks up 26.15.0. 24 "Krypton" 24.24.0 is the other active LTS; 22 "Jod" 22.24.0 is in maintenance. |
| Node `engines` | `>=22` | n/a | `>=22.12` | 22.12 is vite 8's floor. Dev on 22 stays supported; the 22 matrix leg proves it. |
| Host Node | 22.22.1 | 26.15.0 (22 line: 22.24.0) | none | Owner action: upgrade the host when convenient. The lane verified on a user-local 26.15.0 (official tarball, SHA-256 verified). |
| pnpm | 12.23.0 | 12.28.0 | `packageManager: pnpm@12.28.0` | CI no longer repeats the version. corepack fetches it locally. |
| wrangler (deploy) | 4.40.0 | 4.172.1 | held at 4.40.0 | Deploy rule: a newer version is trialled on the `m0-preview` branch at an approved deploy first. |
| Playwright browsers | chromium 1255, firefox 1572, webkit 2388 | same (bundled with 1.65.2) | none (`playwright install` fetched nothing new) | WebKit still needs `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1` on this host. |

## GitHub Actions

| Action | Before | Latest major | Action | Notes |
| --- | --- | --- | --- | --- |
| actions/checkout | v7 | v7 (7.0.1) | current | v5 and later run on Node 24 (runner 2.327.1+, fine on hosted runners); v6 stores credentials in a separate file (we set `persist-credentials: false`). |
| actions/setup-node | v7 | v7 (7.2.0) | current | v5+ auto-caches by `packageManager`; v6 limits auto-cache to npm. We keep the explicit `cache: pnpm`. |
| actions/upload-artifact | v7 | v7 (7.0.2) | current | v6 on Node 24; v7 adds optional unzipped single-file upload. Artifact names are unchanged and unique per job. |
| pnpm/action-setup | v6 | v6 (6.1.1) | current | v5 on Node 24, v6 supports pnpm 11+. Reads `packageManager` (v4+ errors when the `version:` input disagrees, so the input was removed). |

## npm packages

| Name | Before | Latest stable | Action | Notes |
| --- | --- | --- | --- | --- |
| @types/node | 26.6.11 | 26.6.11 | current | Matches the Node 26 line CI targets. |
| typescript | 6.0.3 | 7.0.2 | held at 6.0.3 (latest 6.0.x) | typescript-eslint 8.75.0 (latest) still declares `typescript >=4.8.4 <6.1.0`, so TS 7 cannot be linted. Move when typescript-eslint supports 7. 6.0.3 is the newest 6.0.x. |
| typescript-eslint | 8.74.0 | 8.75.0 | upgraded | Gate for the TypeScript 7 move. |
| eslint | 10.16.0 | 10.16.0 | current | Exact pin listed in `pnpm-workspace.yaml` `minimumReleaseAgeExclude`. |
| @eslint/js | 10.0.1 | 10.0.1 | current | |
| globals | 17.14.0 | 17.15.0 | upgraded |  |
| prettier | 3.10.1 | 3.10.2 | upgraded | No format change. |
| tsx | 4.23.15 | 4.23.15 | current | |
| vite | 8.4.0 | 8.4.2 | upgraded | Root and `@formicarium/app` both pinned to 8.4.2. |
| vitest | 5.1.2 | 5.1.2 | current | |
| @playwright/test | 1.65.1 | 1.65.2 | upgraded |  |
| pixi.js | 8.23.0 | 8.23.0 | current | |
| three | 0.187.0 | 0.187.0 | new, exact pin | `@formicarium/render3d` only (lazy chunk, ADR-012 spike R3D-S). Published 2026-10-30, newest on the registry 2026-12-10. |
| @types/three | 0.187.0 | 0.187.0 | new, exact pin | Types for three (dev). |
| preact | 11.2.0 | 11.3.0 | upgraded |  |

## Notes

- `pnpm install` prints "Packages awaiting approval: pixi.js skills". It is not a build script:
  `skills` is an entry in pixi.js's `files` list (a folder of agent skill docs shipped in the package), and
  its only script is `prepare: husky install`, which pnpm does not run for dependencies. Nothing was
  approved; `allowBuilds` in `pnpm-workspace.yaml` is unchanged (`esbuild: false`).
- minimumReleaseAge: every update installed without a bypass. The `eslint@10.16.0` and
  `@eslint/config-array@0.23.7` exclusions are still present; they can be dropped once a plain install
  works without them (not tried in this audit).
- GitHub Actions were already at the latest majors (checkout v7.0.1, setup-node v7.2.0, upload-artifact
  v7.0.2, pnpm/action-setup v6.1.1), so the workflows are unchanged.

## Determinism check

Goldens must not move on a toolchain change: trail-toy `83a14c0e207e2761`, war-duel
`f7beaaa297ace49c`, m1-colony seed 3, 3000 ticks `177af6b52a35b9dc`. All three were unchanged after the
2026-12-09 update, replayed under Node 22.22.1 and 26.15.0 and (goldens) in three browsers.

## CI runner image for browser jobs (2026-12-10)

`ubuntu-latest` began rolling to Ubuntu 26.04 (image 20261207.x). On it
`playwright install --with-deps webkit` fails because apt has no `libgtk-4-1`, `libsecret` or
`fonts-freefont-ttf` under the names Playwright 1.65.2 asks for (run 48474017797, reruns the same); older
images passed. The two browser jobs (`Playwright` and `golden-replay` matrices) are pinned to
`runs-on: ubuntu-24.04`, a Playwright-supported distro, so chromium, firefox and webkit install the same way
on every run. Other jobs stay on `ubuntu-latest` (they install no browser deps). Alternatives rejected:
installing the renamed 26.04 packages by hand (a fragile list that tracks Playwright internals) and waiting
for a Playwright release with 26.04 deps (none known). Revisit the pin when Playwright documents 26.04
support.
