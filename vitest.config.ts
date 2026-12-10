import { defineConfig } from 'vitest/config';

const packages = ['sim', 'data', 'protocol', 'render', 'render3d', 'ui', 'app', 'tools'] as const;

// Heavy sim tests exceed vitest's 5 s default on a loaded host (load 25-43 here); files that need
// more still call vi.setConfig. Test logic is unchanged.
const testTimeout = 30_000;

export default defineConfig({
  test: {
    testTimeout,
    projects: [
      ...packages.map((name) => ({
        test: {
          name,
          root: `packages/${name}`,
          include: ['src/**/*.test.ts'],
          environment: 'node',
          testTimeout,
        },
      })),
      {
        test: {
          name: 'config',
          root: 'config',
          include: ['**/*.test.ts'],
          exclude: ['fixtures/**', 'node_modules/**'],
          environment: 'node',
          testTimeout,
        },
      },
    ],
  },
});
