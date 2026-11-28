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

First e2e run: `pnpm exec playwright install --with-deps`.

The app needs cross-origin isolation (`SharedArrayBuffer`): Vite dev and preview send COOP/COEP
headers, and `packages/app/public/_headers` does the same on Cloudflare Pages.

## Layout

`packages/` sim, data, protocol, render, ui, app, tools (server is a placeholder); `e2e/`
Playwright; `config/` lint-rule tests. `sim` may import only `data` and `protocol`.
