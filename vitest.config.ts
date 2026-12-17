import { defineConfig } from 'vitest/config';

const packages = ['sim', 'data', 'protocol', 'render', 'render3d', 'ui', 'app', 'tools'] as const;

// Heavy sim tests exceed vitest's 5 s default on a loaded host (load 25-43 here); files that need
// more still call vi.setConfig. Test logic is unchanged.
const testTimeout = 30_000;

// FM_LEAN=1 (the Node 22 job on GitHub) leaves out the slow files; Node 26 and `pnpm check` run
// them all. No test or bound changes: the files are only not collected.
const heavy = [
  '**/zero-alloc.test.ts',
  '**/emergence.test.ts',
  '**/rain-pin.test.ts',
  '**/save-continue.test.ts',
  '**/golden.test.ts',
  '**/env-golden.test.ts',
  '**/real-backend-occupancy.test.ts',
];
const lean = process.env['FM_LEAN'] === '1' ? heavy : [];

export default defineConfig({
  test: {
    testTimeout,
    projects: [
      ...packages.map((name) => ({
        test: {
          name,
          root: `packages/${name}`,
          include: ['src/**/*.test.ts'],
          exclude: ['**/node_modules/**', ...lean],
          environment: 'node',
          testTimeout,
        },
      })),
      {
        test: {
          name: 'config',
          root: 'config',
          include: ['**/*.test.ts'],
          exclude: ['fixtures/**', 'node_modules/**', ...lean],
          environment: 'node',
          testTimeout,
        },
      },
    ],
  },
});
