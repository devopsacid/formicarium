# Dependencies and toolchain

Audit of 2026-11-30 against the npm registry, nodejs.org and GitHub releases. Stable releases only
(no alpha, beta or RC). Update this table whenever a version moves.

## Runtime and tools

| Name | Before | Latest stable | Action | Notes |
| --- | --- | --- | --- | --- |
| Node (CI) | 22 | 26.13.1 (LTS "Lithium", since 2026-10-28) | CI uses 26 via `.nvmrc`; check job also runs 22 | 24 "Krypton" 24.22.3 is the other active LTS; 22 is in maintenance. |
| Node `engines` | `>=22` | n/a | `>=22.12` | 22.12 is vite 8's floor. Dev on 22 stays supported; the 22 matrix leg proves it. |
| Host Node | 22.22.1 | 26.13.1 | none | Owner action: upgrade the host when convenient. The lane verified on a user-local 26.13.1 (checksum verified). |
| pnpm | 12.16.1 | 12.23.0 | `packageManager: pnpm@12.23.0` | CI no longer repeats the version. corepack fetches it locally. |
| wrangler (deploy) | 4.40.0 | 4.169.1 | held at 4.40.0 | `pages deploy` still exists in 4.169.1 (`--help` only checked). Trial on the preview branch at the next approved deploy. |
| Playwright browsers | chromium 1255, firefox 1572, webkit 2388 | same (bundled with 1.65.1) | none | WebKit still needs `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1` on this host. |

## GitHub Actions

| Action | Before | Latest major | Action | Notes |
| --- | --- | --- | --- | --- |
| actions/checkout | v4 | v7 (7.0.1) | upgraded | v5 and later run on Node 24 (runner 2.327.1+, fine on hosted runners); v6 stores credentials in a separate file (we set `persist-credentials: false`). |
| actions/setup-node | v4 | v7 (7.1.0) | upgraded | v5+ auto-caches by `packageManager`; v6 limits auto-cache to npm. We keep the explicit `cache: pnpm`. |
| actions/upload-artifact | v4 | v7 (7.0.2) | upgraded | v6 on Node 24; v7 adds optional unzipped single-file upload. Artifact names are unchanged and unique per job. |
| pnpm/action-setup | v4 | v6 (6.1.1) | upgraded | v5 on Node 24, v6 supports pnpm 11+. Reads `packageManager` (v4+ errors when the `version:` input disagrees, so the input was removed). |

## npm packages

| Name | Before | Latest stable | Action | Notes |
| --- | --- | --- | --- | --- |
| @types/node | 22.20.7 | 26.6.11 | upgraded to ^26.6.11 | Matches the Node 26 line CI targets. |
| typescript | 6.0.3 | 7.0.2 | held at 6.0.3 | typescript-eslint 8.74.0 (latest) declares `typescript >=4.8.4 <6.1.0`. `tsc --noEmit` under 7.0.2 passes in every package (tried with `npx`), so the block is only the lint toolchain. Move when typescript-eslint supports 7. |
| typescript-eslint | 8.74.0 | 8.74.0 | current | Gate for the TypeScript 7 move. |
| eslint | 10.16.0 | 10.16.0 | current | Exact pin listed in `pnpm-workspace.yaml` `minimumReleaseAgeExclude`. |
| @eslint/js | 10.0.1 | 10.0.1 | current | |
| globals | 17.14.0 | 17.14.0 | current | |
| prettier | 3.10.1 | 3.10.1 | current | No format change. |
| tsx | 4.23.15 | 4.23.15 | current | |
| vite | 8.4.0 | 8.4.0 | current | |
| vitest | 5.1.2 | 5.1.2 | current | |
| @playwright/test | 1.65.1 | 1.65.1 | current | |
| pixi.js | 8.23.0 | 8.23.0 | current | |
| preact | 11.2.0 | 11.2.0 | current | |

## Determinism check

Goldens must not move on a toolchain change: trail-toy `83a14c0e207e2761`, war-duel
`f20547a504d04c2f` (both moved on 2026-12-09 by the walker steer cadence, ADR-008 addendum; they were `62dd5d6171510ed3` and `5c5b41aa8cca2385` before). Replayed under Node 22.22.1 and 26.13.1 and in three browsers (see the lane
report).
