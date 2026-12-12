import { defineConfig, devices } from '@playwright/test';

// E2E_PORT lets parallel worktrees (and a busy port 4173) run their own preview server.
const PORT = Number(process.env['E2E_PORT'] ?? 4173);

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  // Software-GL hosts rasterise on the CPU: many parallel pages make screenshots and frame
  // timing unreliable.
  workers: 2,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  // A broken build fails fast on CI instead of burning the job's time limit on retries.
  maxFailures: process.env['CI'] ? 10 : 0,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
    // The app follows prefers-color-scheme (UX-S1). The pixel tests are written for the dark
    // palette; styled.spec.ts covers the light theme on purpose.
    colorScheme: 'dark',
    // The first-run intro card would sit over the view in pixel tests, and a tip bubble would sit
    // over controls and geometry checks: both are off by default. tutorial.spec.ts opts out.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${PORT}`,
          localStorage: [
            { name: 'formicarium.intro.dismissed.v1', value: '1' },
            { name: 'formicarium.hints.v1', value: JSON.stringify({ enabled: false }) },
            // 3D is the default view (owner decision 2026-12-12). The specs written for the flat
            // view pin the player's setting to 2D here; view-default.spec.ts and the 3D cases of
            // ui3d.spec.ts opt out or choose 3D themselves.
            { name: 'formicarium.view.v1', value: '2d' },
          ],
        },
      ],
    },
  },
  webServer: {
    // Serves the already built app (pnpm build); `pnpm e2e` builds first.
    command: `pnpm --filter @formicarium/app exec vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env['CI'],
    timeout: 60_000,
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: 'perf.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      testIgnore: 'perf.spec.ts',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      testIgnore: 'perf.spec.ts',
      use: { ...devices['Desktop Safari'] },
    },
    {
      // Frame-time check: runs after the other projects so that it has the machine to itself.
      name: 'perf',
      testMatch: 'perf.spec.ts',
      dependencies: ['chromium', 'firefox', 'webkit'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
