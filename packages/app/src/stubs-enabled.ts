/**
 * The stub backend (random-walk dots for the bridge and view tests) is development and test
 * tooling. It is only reachable in `vite dev` and in a build made with VITE_FM_E2E_STUB=1
 * (`pnpm --filter @formicarium/app run build:e2e`); in the production build this constant is
 * false at build time, so the bundler drops the dynamic import and the stub never ships.
 */
export const STUBS_ENABLED: boolean =
  import.meta.env.DEV || import.meta.env.VITE_FM_E2E_STUB === '1';
