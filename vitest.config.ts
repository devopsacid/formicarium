import { defineConfig } from 'vitest/config';

const packages = ['sim', 'data', 'protocol', 'render', 'ui', 'app', 'tools'] as const;

export default defineConfig({
  test: {
    projects: [
      ...packages.map((name) => ({
        test: {
          name,
          root: `packages/${name}`,
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      })),
      {
        test: {
          name: 'config',
          root: 'config',
          include: ['**/*.test.ts'],
          exclude: ['fixtures/**', 'node_modules/**'],
          environment: 'node',
        },
      },
    ],
  },
});
