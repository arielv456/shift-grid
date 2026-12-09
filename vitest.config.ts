import { defineConfig } from 'vitest/config';

// Unit tests run with `npm test`; emulator tests (Rules, functions) with `npm run test:emulator`.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'rules',
          root: 'packages/rules',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'web',
          root: 'web',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'functions',
          root: 'functions',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'emulator',
          root: 'functions',
          include: ['test/**/*.test.ts'],
          environment: 'node',
          testTimeout: 20_000,
        },
      },
      {
        test: {
          name: 'build-checks',
          root: 'scripts',
          include: ['**/*.test.mjs'],
          environment: 'node',
        },
      },
    ],
    coverage: {
      provider: 'v8',
      // Resolved against the project's root: `npm run test:coverage` runs only the `rules` project.
      include: ['src/**/*.ts'],
      exclude: ['**/*.test.ts'],
      // AGENTS.md: ≥ 95% line coverage of packages/rules.
      thresholds: { lines: 95 },
    },
  },
});
