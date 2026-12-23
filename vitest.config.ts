import { defineConfig } from 'vitest/config'

const speed = ['tests/srs/bench.test.ts']

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: 'node',
    env: { VIRE_MODE: 'test' },
    testTimeout: 10_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
          exclude: ['tests/e2e/**', ...speed],
          sequence: { groupOrder: 0 },
        },
      },
      // Measured against the clock, so it runs after the others and not beside them.
      { extends: true, test: { name: 'speed', include: speed, sequence: { groupOrder: 1 } } },
    ],
  },
})
